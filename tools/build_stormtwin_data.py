"""StormTwin data: Hurricane Michael (2018) over the Florida Panhandle, for public/stormtwin/.

Writes public/stormtwin/data/: meta.json, model.bin.gz, buildings.bin.gz, book.json, lines.json,
terrain.webp, height.png and terrain.json (the description of the two terrain files, kept so that
--skip-terrain can reuse them; the app reads the same block from meta.json).

What leaves this script, and what does not
  Model      No coefficients and no per-building model output. The fitted fragility model is evaluated here for
             every building over a grid of wind speeds, and only sums per cell are written: for each 0.01-degree
             cell with at least 5 buildings, the expected share of buildings (and of structure value) with any FEMA
             damage and with Major or Destroyed damage, against peak sustained wind, for the stock as built and for
             the same stock with every building in the 2010-2018 design era (Florida Building Code). The wind of a
             table is the wind at the mean position of the cell; each building keeps the ratio of its own peak wind
             to that wind at the actual track, so the actual track reproduces the product exactly. Buildings in
             cells with fewer than 5 are pooled into 0.05-degree blocks, then into county remainders, so that totals
             still cover all buildings. The browser interpolates these tables (logit of the share, linear in log wind).
  Buildings  What the 3D view needs to draw them: position (to about 3 m), a footprint class, a storey class and the
             public FEMA remote-sensing damage level. No address, owner, parcel id, value or model output.
  Book       600 synthetic loans on single-family homes drawn with a fixed seed: position, structure value from
             the public inventory (USACE NSI), a synthetic balance at 55-90% of it, and the cell the home is in.

Inputs (read-only)
  --src    HurricaneVuln project folder (env HURRICANEVULN_DIR): the `hurricanevuln` package, web/bundle.json
           (fitted model, product specification, parity cases), data/processed/fragility.csv (130,744 buildings:
           location, attributes, structure value, observed damage), data/raw/hurdat2_atlantic.txt (NOAA best track)
           and data/raw/fema_rs_wind_points.csv (FEMA remote-sensing damage points, for the level mix).
  --flood  Flood product folder (env ECI_FLOOD): USGS 3DEP one-arc-second elevation tiles in
           data/raw/dem3dep_1as and the Annual NLCD land cover GeoTIFF in data/raw/nlcd/LndCov.
  --cache  Folder for the two Census boundary files, downloaded once (env ECI_CACHE_DIR).

Checks made on every run (the script stops if one fails)
  1. The 25 parity cases of the bundle reproduce (model identical to the published portal).
  2. The running peak wind equals the wind_ms column of fragility.csv for every building.
  3. Table interpolation against exact evaluation at winds between the knots.
  4. Totals as the browser computes them (wind at the mean position of each cell, tables interpolated) against
     the product's building-by-building totals. Both are written to meta.json for tools/qa_stormtwin.mjs.

Run:  python tools/build_stormtwin_data.py     (numpy, pandas, scipy, shapely, geopandas, rasterio, pillow)
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import urllib.request

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
OUT_DIR = os.path.join(PROJECT, "public", "stormtwin", "data")
STATES_URL = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_500k.zip"
COUNTIES_URL = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_county_500k.zip"

LANDFALL_UTC = "2018-10-10 17:30"          # best-track landfall record: 30.0N 85.5W, 140 kt
BBOX = (-86.75, 29.35, -83.65, 31.80)      # scene frame: w, s, e, n
TRACK_H = (-18.0, 14.0)                    # track steps published, hours relative to landfall
CELL, BLOCK, MIN_N = 0.01, 0.05, 5
# Wind at which the tables are evaluated. The severe class rises very steeply above 55 m/s, so the knots are 1 m/s
# apart there. The tables stop just above the strongest wind in the fitting data: the browser caps the wind used for
# damage at that value, so the fitted model is never extrapolated upwards.
KNOTS_MS = [10, 20, 28, 34, 38, 42, 44, 46, 48, 50, 52] + list(range(54, 74))
LOGIT_SCALE = 1000.0                       # tables are int16 of logit(share) * 1000
TEX_W = 4096                               # terrain texture width, pixels
HEIGHT_W = 1024                            # height map width, pixels
HEIGHT_STEP_M = 0.5                        # one grey level of the height map
BOOK_N, BOOK_SEED = 600, 20181010
INFLOW_DEG = 20.0

PLACES = [  # name, lat, lon, rank (0 = always shown)
    ["Panama City", 30.159, -85.660, 0], ["Mexico Beach", 29.948, -85.420, 0], ["Port St. Joe", 29.812, -85.303, 0],
    ["Tallahassee", 30.438, -84.281, 0], ["Marianna", 30.774, -85.227, 0], ["Albany", 31.578, -84.156, 0],
    ["Apalachicola", 29.726, -84.983, 1], ["Tyndall AFB", 30.070, -85.576, 1], ["Panama City Beach", 30.177, -85.806, 1],
    ["Lynn Haven", 30.245, -85.648, 2], ["Callaway", 30.153, -85.570, 2], ["Wewahitchka", 30.113, -85.200, 1],
    ["Blountstown", 30.444, -85.045, 1], ["Chipley", 30.782, -85.538, 1], ["Quincy", 30.587, -84.583, 1],
    ["Bainbridge", 30.904, -84.575, 1], ["Donalsonville", 31.040, -84.879, 1], ["Camilla", 31.231, -84.210, 1],
    ["Blakely", 31.378, -84.934, 1], ["Colquitt", 31.171, -84.733, 2], ["Dothan", 31.223, -85.390, 1],
]


# ───────────────────────────────────────────── model and wind (same helpers as build_hero_hurricane.py)

def load_models(bundle):
    """The package's GroupLogit objects carrying the published coefficients."""
    from hurricanevuln.model import Design, GroupLogit

    def one(j):
        dj = j["design"]
        dz = Design(dj["cats"], dj["refs"], num=dj["num"], extra=dj["extra"])
        dz.levels, dz.freq, dz.mean, dz.sd, dz.columns = dj["levels"], dj["freq"], dj["mean"], dj["sd"], dj["columns"]
        m = GroupLogit(dz, group="county_fips")
        m.mu, m.beta, m.tau2, m.groups = float(j["mu"]), np.asarray(j["beta"], float), float(j["tau2"]), dict(j["groups"])
        return m
    return one(bundle["frag"]["any"]), one(bundle["frag"]["des"])


def predict(m_any, m_des, d):
    """P(any damage) and P(Major or Destroyed), with the fitted effect of the building's county (replay)."""
    pa = m_any.predict(d, group_known=True)
    return pa, pa * m_des.predict(d, group_known=True)


def step_parameters(track):
    from hurricanevuln import windfield as W
    tr = W.interpolate(track)
    vmax = tr.vmax_kt.to_numpy() * W.KT
    vt = tr.vt.to_numpy()
    rm = W.rmax_km(vmax, tr.lat.to_numpy(), tr.rmw_nm.to_numpy())
    return {"time": tr.time, "lat": tr.lat.to_numpy(), "lon": tr.lon.to_numpy(), "vmax": vmax, "vt": vt, "rm": rm,
            "b": W.holland_b(rm, tr.lat.to_numpy()), "vsym": np.maximum(vmax - 0.5 * vt, 0.0),
            "clat": np.radians(tr.lat.to_numpy()), "clon": np.radians(tr.lon.to_numpy()),
            "head": tr.heading.to_numpy(), "R": W.R_EARTH}


def wind_at(P, i, lat_r, lon_r):
    """Sustained wind (m/s) at step i and the bearing of the site from the centre: the formula of windfield.peak_wind."""
    dy = (lat_r - P["clat"][i]) * P["R"]
    dx = (lon_r - P["clon"][i]) * P["R"] * np.cos(P["clat"][i])
    r = np.maximum(np.hypot(dx, dy), 0.5)
    phi = np.arctan2(dx, dy)
    x = (P["rm"][i] / r) ** P["b"][i]
    v = (P["vsym"][i] + 0.5 * P["vt"][i] * np.cos(phi - P["head"][i] - np.pi / 2)) * np.sqrt(x * np.exp(1.0 - x))
    return v, phi


def logit(p):
    p = np.clip(p, 1e-9, 1 - 1e-9)
    return np.log(p / (1 - p))


def expit(z):
    return 1.0 / (1.0 + np.exp(-z))


def interp_tables(tab, v):
    """What the browser does: logit of the share, linear in log wind between knots, flat beyond the ends.
    tab: (cells, knots) logits; v: (cells,) wind. Returns shares."""
    x = np.log(np.clip(v, KNOTS_MS[0], KNOTS_MS[-1]))
    kx = np.log(np.asarray(KNOTS_MS, float))
    j = np.clip(np.searchsorted(kx, x, side="right") - 1, 0, len(kx) - 2)
    f = (x - kx[j]) / (kx[j + 1] - kx[j])
    rows = np.arange(tab.shape[0])
    return expit(tab[rows, j] * (1 - f) + tab[rows, j + 1] * f)


# ───────────────────────────────────────────── boundaries

def fetch(url, cache):
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, os.path.basename(url))
    if not os.path.exists(path):
        print("downloading", url)
        urllib.request.urlretrieve(url, path)
    return path


def flat(g):
    if hasattr(g, "geoms"):
        for p in g.geoms:
            yield from flat(p)
    elif not g.is_empty:
        yield g


def lines_block(cache):
    """State lines, county lines and the outline of the land inside the frame, as lon / lat polylines."""
    import geopandas as gpd
    from shapely import box, intersection, line_merge, union_all
    from shapely.geometry import MultiLineString

    clip = box(*BBOX)
    st = gpd.read_file("zip://" + fetch(STATES_URL, cache)).to_crs(4326)
    st = st[st.STUSPS.isin(["FL", "AL", "GA"])]
    geoms = {r.STUSPS: r.geometry for r in st.itertuples()}
    shared = []
    for a, b in (("FL", "AL"), ("FL", "GA"), ("AL", "GA")):
        both = intersection(intersection(geoms[a].boundary, geoms[b].boundary), clip)
        shared += [p for p in flat(both) if p.geom_type == "LineString"]
    states = line_merge(MultiLineString(shared))

    co = gpd.read_file("zip://" + fetch(COUNTIES_URL, cache)).to_crs(4326)
    co = co[co.STATEFP.isin(["12", "01", "13"]) & co.intersects(clip)]
    names = {r.GEOID: f"{r.NAME} County, {r.STUSPS}" for r in co.itertuples()}
    # every county edge once: the union of the boundaries, minus the state lines and the sea-side outline
    edges = intersection(union_all([g.boundary for g in co.geometry]), clip)
    land = intersection(union_all(list(geoms.values())), clip)
    coast = intersection(land.boundary, clip.buffer(-1e-6))
    inner = edges.difference(coast.buffer(0.004)).difference(states.buffer(0.004))

    def polylines(g, tol, min_len=0.01):
        out = []
        for p in flat(g.simplify(tol, preserve_topology=False)):
            if p.geom_type != "LineString" or p.length < min_len:
                continue
            c = [[round(x, 4), round(y, 4)] for x, y in p.coords]
            c = [q for k, q in enumerate(c) if k == 0 or q != c[k - 1]]
            if len(c) >= 2:
                out.append(c)
        return out

    block = {"states": polylines(states, 0.002), "counties": polylines(line_merge(inner) if inner.geom_type != "LineString" else inner, 0.003),
             "coast": polylines(line_merge(coast) if coast.geom_type != "LineString" else coast, 0.0012, min_len=0.004),
             "source": "US Census Bureau cartographic boundary files cb_2023_us_state_500k and cb_2023_us_county_500k"}
    print(f"lines: {len(block['states'])} state, {len(block['counties'])} county, {len(block['coast'])} coast polylines, "
          f"{len(json.dumps(block, separators=(',', ':'))) / 1e3:.0f} KB")
    return block, names


# ───────────────────────────────────────────── terrain

def terrain(flood_dir, out_dir):
    """Relief texture (land cover tone times hillshade, sea, shoreline) and an 8-bit height map for the frame."""
    import rasterio
    from PIL import Image
    from rasterio.enums import Resampling
    from rasterio.transform import from_bounds as tf_from_bounds
    from rasterio.vrt import WarpedVRT
    from rasterio.windows import from_bounds
    from scipy import ndimage

    w, s, e, n = BBOX
    lat0 = 0.5 * (s + n)
    tex_h = int(round(TEX_W * (n - s) / ((e - w) * np.cos(np.radians(lat0)))))
    # elevation: mosaic of the one-degree tiles at 2 arc-seconds, then resized to the texture grid
    step = 2.0 / 3600.0
    mw, mh = int(round((e - w) / step)), int(round((n - s) / step))
    dem = np.zeros((mh, mw), np.float32)
    tiles = 0
    for la in range(int(np.floor(s)), int(np.ceil(n))):
        for lo in range(int(np.floor(w)), int(np.ceil(e))):
            path = os.path.join(flood_dir, "data", "raw", "dem3dep_1as", f"USGS_1_n{la + 1:02d}w{-lo:03d}.tif")
            if not os.path.exists(path):
                continue                                     # a tile that is all sea is not on disk
            tw, ts, te, tn = max(w, lo), max(s, la), min(e, lo + 1), min(n, la + 1)
            with rasterio.open(path) as src:
                win = from_bounds(tw, ts, te, tn, transform=src.transform)
                hh, ww = int(round((tn - ts) / step)), int(round((te - tw) / step))
                a = src.read(1, window=win, out_shape=(hh, ww), resampling=Resampling.average, boundless=True, fill_value=0)
                if src.nodata is not None:
                    a = np.where(a == src.nodata, 0, a)
            r0, c0 = int(round((n - tn) / step)), int(round((tw - w) / step))
            dem[r0:r0 + hh, c0:c0 + ww] = np.maximum(a, -5)[: mh - r0, : mw - c0]
            tiles += 1
    print(f"elevation: {tiles} tiles, {mw} x {mh} at 2 arc-seconds, max {dem.max():.0f} m")
    elev = np.asarray(Image.fromarray(dem).resize((TEX_W, tex_h), Image.BILINEAR), np.float32)

    # land cover at twice the texture grid (nearest), then 2 x 2 block shares
    nlcd = os.path.join(flood_dir, "data", "raw", "nlcd", "LndCov", "Annual_NLCD_LndCov_2024_CU_C1V1.tif")
    with rasterio.open(nlcd) as src, WarpedVRT(src, crs="EPSG:4326", resampling=Resampling.nearest,
                                                transform=tf_from_bounds(w, s, e, n, TEX_W * 2, tex_h * 2),
                                                width=TEX_W * 2, height=tex_h * 2) as vrt:
        lc = vrt.read(1)

    def share(mask):
        return mask.reshape(tex_h, 2, TEX_W, 2).mean(axis=(1, 3)).astype(np.float32)

    # anything that is not a land class is water: open water (11), and the sea beyond the raster (no data)
    land_classes = np.isin(lc, [21, 22, 23, 24, 31, 41, 42, 43, 52, 71, 81, 82, 90, 95])
    water = share(~land_classes)
    developed_hi = share((lc == 23) | (lc == 24))
    developed_lo = share((lc == 21) | (lc == 22))
    forest = share((lc == 41) | (lc == 42) | (lc == 43))
    wet = share((lc == 90) | (lc == 95))
    farm = share((lc == 81) | (lc == 82))
    open_ = share((lc == 52) | (lc == 71) | (lc == 31))

    # hillshade: the Panhandle is flat, so the relief is exaggerated for shading
    px_m = (n - s) / tex_h * 111_195.0
    sm = ndimage.gaussian_filter(elev, 1.2)
    gy, gx = np.gradient(sm * 14.0, px_m)
    az, alt = np.radians(315.0), np.radians(42.0)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(gy, -gx)
    hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect - np.pi / 2)
    hs = np.clip(1.0 + 0.62 * (hs - np.sin(alt)) / max(1e-6, 1 - np.sin(alt)), 0.66, 1.34)

    tone = (29 * forest + 34 * wet + 47 * farm + 41 * open_ + 70 * developed_lo + 104 * developed_hi)
    land_share = np.maximum(1e-6, forest + wet + farm + open_ + developed_lo + developed_hi)
    tone = np.where(land_share > 0.05, tone / land_share, 36.0) * hs
    warm = np.stack([tone * 1.02, tone * 1.0, tone * 0.955], -1)          # a slightly warm grey, no hue beyond that
    # sea: near black, a little lighter within a few kilometres of the shore
    sea_mask = water > 0.5
    dist_px = ndimage.distance_transform_edt(sea_mask)
    near = np.exp(-dist_px * px_m / 9000.0)
    sea = np.stack([13 + 9 * near, 15 + 10 * near, 17 + 11 * near], -1)
    rgb = warm * (1 - water[..., None]) + sea * water[..., None]
    # shoreline: one pale pixel where land meets water
    edge = ndimage.binary_dilation(sea_mask) & ~sea_mask
    rgb[edge] = rgb[edge] * 0.35 + np.array([150, 147, 138]) * 0.65
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB")
    tpath = os.path.join(out_dir, "terrain.webp")
    img.save(tpath, "WEBP", quality=84, method=6)

    hh = int(round(HEIGHT_W * tex_h / TEX_W))
    hm = np.asarray(Image.fromarray(np.where(sea_mask, 0, np.maximum(elev, 0)).astype(np.float32)).resize((HEIGHT_W, hh), Image.BILINEAR))
    hm = ndimage.gaussian_filter(hm, 0.8)
    Image.fromarray(np.clip(np.round(hm / HEIGHT_STEP_M), 0, 255).astype(np.uint8), "L").save(os.path.join(out_dir, "height.png"), optimize=True)
    print(f"terrain: {TEX_W} x {tex_h} texture {os.path.getsize(tpath) / 1e6:.2f} MB, height map {HEIGHT_W} x {hh}")
    return {"texture": {"file": "terrain.webp", "width": TEX_W, "height": tex_h},
            "height": {"file": "height.png", "width": HEIGHT_W, "height": hh, "step_m": HEIGHT_STEP_M, "max_m": round(float(hm.max()), 1)},
            "source": "elevation: USGS 3DEP one arc-second; land cover and water: Annual NLCD 2024 (USGS)"}


# ───────────────────────────────────────────── main

def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.environ.get("HURRICANEVULN_DIR", os.path.join("..", "hurricanevuln")))
    ap.add_argument("--flood", default=os.environ.get("ECI_FLOOD", os.path.join("..", "flood-risk-atlas")))
    ap.add_argument("--cache", default=os.environ.get("ECI_CACHE_DIR", os.path.join(HERE, ".capture", "cache")))
    ap.add_argument("--out", default=OUT_DIR)
    ap.add_argument("--skip-terrain", action="store_true", help="keep the terrain files already in the output folder")
    args = ap.parse_args()
    sys.path.insert(0, args.src)
    from hurricanevuln import product, windfield as W
    from hurricanevuln.fragility import prepare
    os.makedirs(args.out, exist_ok=True)

    bundle = json.load(open(os.path.join(args.src, "web", "bundle.json"), encoding="utf-8"))
    m_any, m_des = load_models(bundle)

    # 1. parity with the published portal (county effect integrated out, as the portal computes)
    cases = pd.DataFrame([c["x"] for c in bundle["frag_cases"]])
    pa = m_any.predict(cases, group_known=False)
    pdes = pa * m_des.predict(cases, group_known=False)
    err = max(np.abs(pa - [c["p_any"] for c in bundle["frag_cases"]]).max(),
              np.abs(pdes - [c["p_des"] for c in bundle["frag_cases"]]).max())
    assert err < 1e-9, f"model parity failed: {err}"
    print(f"model parity: {len(cases)} cases, max abs difference {err:.1e}")

    fr = pd.read_csv(os.path.join(args.src, "data", "processed", "fragility.csv"), dtype={"county_fips": str})
    d = product.apply(prepare(fr), bundle["spec"])
    n = len(d)
    lat, lon = d.lat.to_numpy(), d.lon.to_numpy()
    lat_r, lon_r = np.radians(lat), np.radians(lon)
    value = d.val_struct.to_numpy(float)
    obs = fr.damage.to_numpy(int)
    assert BBOX[0] < lon.min() and lon.max() < BBOX[2] and BBOX[1] < lat.min() and lat.max() < BBOX[3], "a building lies outside the frame"

    # 2. wind, step by step
    storms = W.parse_hurdat2(os.path.join(args.src, "data", "raw", "hurdat2_atlantic.txt"))
    track = W.find(storms, "Michael", 2018)["track"]
    P = step_parameters(track)
    landfall = pd.Timestamp(LANDFALL_UTC)
    t_h = (P["time"] - landfall).dt.total_seconds().to_numpy() / 3600.0
    i_land = int(np.argmin(np.abs(t_h)))
    assert abs(t_h[i_land]) < 1e-9, "the best track has no step at the landfall time"
    ti = np.flatnonzero((t_h >= TRACK_H[0] - 1e-9) & (t_h <= TRACK_H[1] + 1e-9))
    peak = np.zeros(n)
    for i in ti:
        peak = np.maximum(peak, wind_at(P, i, lat_r, lon_r)[0])
    err = float(np.abs(peak - fr.wind_ms.to_numpy()).max())
    assert err < 1e-6, f"peak wind inside the published window differs from fragility.csv: {err}"
    print(f"wind parity: peak over steps {TRACK_H[0]:+.0f} h to {TRACK_H[1]:+.0f} h equals fragility.csv wind_ms for all {n:,} buildings "
          f"(max abs difference {err:.1e}); wind range {peak.min():.1f} to {peak.max():.1f} m/s")

    # product totals, building by building
    dd = d.assign(wind_ms=peak)
    ka, kd = predict(m_any, m_des, dd)
    product_totals = {"n": n, "exp_any": round(float(ka.sum()), 1), "exp_sev": round(float(kd.sum()), 1),
                      "obs_any": int((obs > 0).sum()), "obs_sev": int((obs == 2).sum()),
                      "value_usd": round(float(value.sum())), "val_any_usd": round(float((value * ka).sum())),
                      "val_sev_usd": round(float((value * kd).sum()))}
    print("product totals:", product_totals)

    # 3. groups: 0.01-degree cells, then 0.05-degree blocks, then county remainders
    county = d.county_fips.to_numpy()
    cx, cy = np.floor(lon / CELL).astype(int), np.floor(lat / CELL).astype(int)
    key = pd.Series(list(zip(cx, cy)))
    size = key.map(key.value_counts())
    gid = np.full(n, -1)
    kind = []
    k0 = key[size.to_numpy() >= MIN_N]
    codes, uniq = pd.factorize(k0)
    gid[k0.index.to_numpy()] = codes
    kind += [0] * len(uniq)
    left = np.flatnonzero(gid < 0)
    bkey = pd.Series(list(zip(np.floor(lon[left] / BLOCK).astype(int), np.floor(lat[left] / BLOCK).astype(int))), index=left)
    bsize = bkey.map(bkey.value_counts())
    k1 = bkey[bsize.to_numpy() >= MIN_N]
    codes, uniq = pd.factorize(k1)
    gid[k1.index.to_numpy()] = len(kind) + codes
    kind += [1] * len(uniq)
    left = np.flatnonzero(gid < 0)
    if len(left):
        ckey = pd.Series(county[left], index=left)
        csize = ckey.map(ckey.value_counts())
        k2 = ckey[csize.to_numpy() >= MIN_N]
        codes, uniq = pd.factorize(k2)
        gid[k2.index.to_numpy()] = len(kind) + codes
        kind += [2] * len(uniq)
        left = np.flatnonzero(gid < 0)
        if len(left):                                   # fewer than five left in a county: join the nearest group
            for b in left:
                dist = (lon[gid >= 0] - lon[b]) ** 2 + (lat[gid >= 0] - lat[b]) ** 2
                gid[b] = gid[gid >= 0][int(np.argmin(dist))]
    ng = len(kind)
    kind = np.asarray(kind)
    gn = np.bincount(gid, minlength=ng)
    assert gn.min() >= MIN_N and gn.sum() == n
    print(f"groups: {int((kind == 0).sum()):,} cells of {CELL} deg with {gn[kind == 0].sum():,} buildings, "
          f"{int((kind == 1).sum()):,} blocks of {BLOCK} deg with {gn[kind == 1].sum():,}, "
          f"{int((kind == 2).sum())} county remainders with {gn[kind == 2].sum():,}; smallest group {gn.min()}")

    order = np.argsort(gid, kind="stable")
    b0 = np.concatenate([[0], np.cumsum(gn)[:-1]])
    g_lon = np.bincount(gid, weights=lon, minlength=ng) / gn
    g_lat = np.bincount(gid, weights=lat, minlength=ng) / gn
    g_val = np.bincount(gid, weights=value, minlength=ng)
    g_obs_any = np.bincount(gid, weights=(obs > 0).astype(float), minlength=ng)
    g_obs_sev = np.bincount(gid, weights=(obs == 2).astype(float), minlength=ng)
    counties = sorted(set(county))
    cidx = {c: k for k, c in enumerate(counties)}
    g_county = np.array([np.bincount([cidx[c] for c in county[gid == g]], minlength=len(counties)).argmax() for g in range(ng)])

    # reference wind of each group: the peak at the mean position of its buildings, as the browser computes it
    g_lat_r, g_lon_r = np.radians(g_lat), np.radians(g_lon)
    g_ref = np.zeros(ng)
    for i in ti:
        g_ref = np.maximum(g_ref, wind_at(P, i, g_lat_r, g_lon_r)[0])
    ratio = peak / g_ref[gid]                   # each building against the reference point of its group, at the actual track
    print(f"wind inside groups: building peak over group reference, 1st to 99th percentile "
          f"{np.percentile(ratio, 1):.3f} to {np.percentile(ratio, 99):.3f}")

    # 4. tables: the fitted model with the reference wind at each knot (a building sees knot x its own ratio), summed per group
    cases_stock = {"built": d, "code": d.assign(era="2010_2018")}
    tabs = {}
    for name, frame in cases_stock.items():
        t_any = np.zeros((ng, len(KNOTS_MS)))
        t_sev = np.zeros_like(t_any)
        v_any = np.zeros_like(t_any)
        v_sev = np.zeros_like(t_any)
        for k, v in enumerate(KNOTS_MS):
            pa, ps = predict(m_any, m_des, frame.assign(wind_ms=float(v) * ratio))
            t_any[:, k] = np.bincount(gid, weights=pa, minlength=ng) / gn
            t_sev[:, k] = np.bincount(gid, weights=ps, minlength=ng) / gn
            v_any[:, k] = np.bincount(gid, weights=pa * value, minlength=ng) / g_val
            v_sev[:, k] = np.bincount(gid, weights=ps * value, minlength=ng) / g_val
        tabs[name] = [np.clip(np.round(logit(t) * LOGIT_SCALE), -32000, 32000).astype("<i2") for t in (t_any, t_sev, v_any, v_sev)]
    as_float = {name: [t.astype(float) / LOGIT_SCALE for t in ts] for name, ts in tabs.items()}

    # 5. interpolation against exact evaluation between the knots
    worst = [0.0, 0.0]
    for v in (33.0, 43.0, 47.0, 51.0, 53.0, 54.5, 56.5, 58.5, 60.5, 62.5, 64.5, 66.5, 68.5, 70.5, 71.5):
        pa, ps = predict(m_any, m_des, d.assign(wind_ms=v * ratio))
        for j, p in enumerate((pa, ps)):
            exact = np.bincount(gid, weights=p, minlength=ng).sum()
            approx = (gn * interp_tables(as_float["built"][j], np.full(ng, v))).sum()
            worst[j] = max(worst[j], abs(exact - approx) / max(1.0, exact))
            if j == 1 and v in (56.5, 62.5, 68.5, 71.5):
                print(f"    uniform reference wind {v:4.1f} m/s: severe, exact {exact:10.1f}, tables {approx:10.1f}")
    assert worst[0] < 0.004 and worst[1] < 0.012, f"table interpolation is off by {worst}"
    print(f"table interpolation: largest relative error of the expected totals at winds between knots: "
          f"any damage {worst[0]:.5f}, severe {worst[1]:.5f}")

    # 6. what the browser computes at the actual track: wind at the mean position of each group, tables interpolated
    g_peak = np.zeros(ng)
    series = {"t_h": [], "exp_any": [], "exp_sev": []}
    for i in ti:
        g_peak = np.maximum(g_peak, wind_at(P, i, g_lat_r, g_lon_r)[0])
        if abs((t_h[i] * 4) % 8) < 1e-9:                    # every two hours
            series["t_h"].append(round(float(t_h[i]), 2))
            series["exp_any"].append(round(float((gn * interp_tables(as_float["built"][0], g_peak)).sum()), 1))
            series["exp_sev"].append(round(float((gn * interp_tables(as_float["built"][1], g_peak)).sum()), 1))
    b_any = gn * interp_tables(as_float["built"][0], g_peak)
    b_sev = gn * interp_tables(as_float["built"][1], g_peak)
    bv_any = g_val * interp_tables(as_float["built"][2], g_peak)
    bv_sev = g_val * interp_tables(as_float["built"][3], g_peak)
    c_any = gn * interp_tables(as_float["code"][0], g_peak)
    c_sev = gn * interp_tables(as_float["code"][1], g_peak)
    browser = {"exp_any": round(float(b_any.sum()), 1), "exp_sev": round(float(b_sev.sum()), 1),
               "val_any_usd": round(float(bv_any.sum())), "val_sev_usd": round(float(bv_sev.sum())),
               "code_exp_any": round(float(c_any.sum()), 1), "code_exp_sev": round(float(c_sev.sum()), 1), "series": series}
    for a, b in (("exp_any", "exp_any"), ("exp_sev", "exp_sev"), ("val_any_usd", "val_any_usd"), ("val_sev_usd", "val_sev_usd")):
        rel = abs(browser[a] - product_totals[b]) / product_totals[b]
        assert rel < 0.005, f"{a}: browser {browser[a]} against product {product_totals[b]}"
    print("as the browser computes:", {k: v for k, v in browser.items() if k != "series"})
    by_county = []
    for k, c in enumerate(counties):
        m = g_county == k
        by_county.append({"fips": c, "n": int(gn[m].sum()), "exp_any": round(float(b_any[m].sum()), 1), "exp_sev": round(float(b_sev[m].sum()), 1),
                          "obs_any": int(g_obs_any[m].sum()), "obs_sev": int(g_obs_sev[m].sum())})

    # 7. binary files
    def gz(path, *arrays):
        raw = b"".join(a.tobytes() for a in arrays)
        with gzip.GzipFile(path, "wb", compresslevel=9, mtime=0) as fh:
            fh.write(raw)
        return len(raw), os.path.getsize(path)

    f32 = lambda a: np.asarray(a, "<f4")
    cols = [("lon", g_lon), ("lat", g_lat), ("n", gn), ("value_usd", g_val), ("obs_any", g_obs_any), ("obs_sev", g_obs_sev),
            ("county", g_county), ("kind", kind), ("b0", b0)]
    table_names = [f"{case}_{t}" for case in ("built", "code") for t in ("n_any", "n_sev", "v_any", "v_sev")]
    raw, packed = gz(os.path.join(args.out, "model.bin.gz"), *[f32(a) for _, a in cols],
                     *[t for case in ("built", "code") for t in tabs[case]])
    print(f"model.bin.gz: {raw / 1e3:.0f} KB raw, {packed / 1e3:.0f} KB packed")

    # buildings, in group order: x, y as uint16 over their own bounding box, one byte of flags
    bw, bs, be, bn = lon.min() - 1e-4, lat.min() - 1e-4, lon.max() + 1e-4, lat.max() + 1e-4
    qx = np.round((lon[order] - bw) / (be - bw) * 65535).astype("<u2")
    qy = np.round((lat[order] - bs) / (bn - bs) * 65535).astype("<u2")
    storeys = fr.storeys.astype(str).to_numpy()
    floors = np.where(storeys == "1", 0, np.where(storeys == "2", 1, 2))
    area_m2 = (fr.sqft.to_numpy(float) * 0.092903) / np.where(floors == 0, 1, np.where(floors == 1, 2, 3))
    foot = np.digitize(np.nan_to_num(area_m2, nan=150.0), [140.0, 320.0, 1200.0])           # 0 house, 1 large house, 2 block, 3 hall
    flags = (foot | (floors << 2) | (obs << 4)).astype("u1")[order]
    raw, packed = gz(os.path.join(args.out, "buildings.bin.gz"), qx, qy, flags)
    print(f"buildings.bin.gz: {n:,} buildings, {raw / 1e3:.0f} KB raw, {packed / 1e3:.0f} KB packed")

    # 8. synthetic book: single-family homes, fixed seed, balance at 55-90% of the structure value
    rng = np.random.default_rng(BOOK_SEED)
    cand = np.flatnonzero((fr.use.to_numpy() == "single_family") & (value >= 60_000) & (value <= 1_200_000))
    pick = rng.choice(cand, BOOK_N, replace=False)
    ltv = 0.55 + 0.35 * rng.random(BOOK_N)
    book = {"about": "Synthetic loans for demonstration: 600 single-family homes drawn at random (fixed seed) from the buildings in "
                     "the model, each with the structure value of the public inventory (USACE NSI) and a synthetic balance at "
                     "55 to 90% of it. No real borrowers, loans or balances.",
            "fields": ["id", "lon", "lat", "value_usd", "balance_usd", "group"],
            "rows": [[f"L-{k + 1:04d}", round(float(lon[b]), 4), round(float(lat[b]), 4), int(round(value[b], -2)),
                      int(round(value[b] * ltv[k], -2)), int(gid[b])] for k, b in enumerate(pick)]}
    json.dump(book, open(os.path.join(args.out, "book.json"), "w", encoding="utf-8"), separators=(",", ":"))

    # 9. boundaries, terrain
    lines, county_names = lines_block(args.cache)
    json.dump(lines, open(os.path.join(args.out, "lines.json"), "w", encoding="utf-8"), separators=(",", ":"))
    tpath = os.path.join(args.out, "terrain.json")
    if args.skip_terrain and os.path.exists(tpath):
        terr = json.load(open(tpath, encoding="utf-8"))
    else:
        terr = terrain(args.flood, args.out)
        json.dump(terr, open(tpath, "w", encoding="utf-8"), separators=(",", ":"))

    # 10. track steps, wind parity points, FEMA level mix
    trk = [{"t_h": round(float(t_h[i]), 2), "lat": round(float(P["lat"][i]), 5), "lon": round(float(P["lon"][i]), 5),
            "vmax_ms": round(float(P["vmax"][i]), 4), "rmw_km": round(float(P["rm"][i]), 4), "b": round(float(P["b"][i]), 6),
            "vt_ms": round(float(P["vt"][i]), 5), "heading_deg": round(float(np.degrees(P["head"][i])) % 360, 4)}
           for i in ti]
    rng = np.random.default_rng(20181010)
    parity = []
    for _ in range(24):
        i = int(rng.choice(np.flatnonzero((t_h >= -10) & (t_h <= 10))))
        la, lo = float(rng.uniform(29.5, 31.6)), float(rng.uniform(-86.5, -83.8))
        v, _phi = wind_at(P, i, np.radians(la), np.radians(lo))
        parity.append({"lat": round(la, 4), "lon": round(lo, 4), "t_h": round(float(t_h[i]), 2), "wind_ms": round(float(v), 4)})
    pts = pd.read_csv(os.path.join(args.src, "data", "raw", "fema_rs_wind_points.csv"), usecols=["DMG_LEVEL", "EVENT_NAME"])
    mix = pts[pts.EVENT_NAME.str.contains("Michael")].DMG_LEVEL.value_counts().to_dict()
    # context for the loss-given-damage default: what FEMA verified per inspected home after this storm
    hl = pd.read_csv(os.path.join(args.src, "data", "processed", "household_loss.csv"), usecols=["storm", "loss"])
    hl = hl[hl.storm == "Michael 2018"]
    sf = value[fr.use.to_numpy() == "single_family"]
    context = {"ihp_homes": int(len(hl)), "ihp_mean_verified_loss_usd": round(float(hl.loss.mean())),
               "ihp_mean_verified_loss_damaged_usd": round(float(hl.loss[hl.loss > 0].mean())),
               "ihp_share_with_loss": round(float((hl.loss > 0).mean()), 3),
               "median_single_family_value_usd": round(float(np.median(sf)), -2), "single_family_homes": int(len(sf))}
    print("context:", context)

    meta = {
        "event": "Hurricane Michael", "date": "2018-10-10", "landfall": "near Mexico Beach, Florida", "landfall_utc": "2018-10-10T17:30Z",
        "surge": True,  # the surge module lives in public/stormtwin/surge (tools/build_stormtwin_surge.py)
        "bbox": list(BBOX),
        "track": trk,
        "wind": {"R_km": P["R"], "r_min_km": 0.5, "asym": 0.5, "step_min": 15, "kt_ms": W.KT, "inflow_deg": INFLOW_DEG,
                 "b_vickery": [1.881, 0.00557, 0.01097, 0.8, 2.2], "parity": parity,
                 "fitted_range_ms": [round(float(peak.min()), 2), round(float(peak.max()), 2)]},
        "model": {"file": "model.bin.gz", "groups": ng, "knots_ms": KNOTS_MS, "logit_scale": LOGIT_SCALE,
                  "columns": [c for c, _ in cols], "tables": table_names, "cell_deg": CELL, "block_deg": BLOCK, "min_buildings": MIN_N,
                  "kinds": ["cell", "block", "county remainder"]},
        "buildings": {"file": "buildings.bin.gz", "count": n, "bbox": [float(bw), float(bs), float(be), float(bn)],
                      "flags": "bits 0-1 footprint class (0 house, 1 large house, 2 block, 3 hall), bits 2-3 storeys (0 one, 1 two, 2 three or more), "
                               "bits 4-5 FEMA remote-sensing level (0 no record, 1 Affected or Minor, 2 Major or Destroyed)"},
        "counties": [{"fips": c, "name": county_names.get(c, c)} for c in counties],
        "by_county": by_county,
        "places": [{"name": p[0], "lat": p[1], "lon": p[2], "rank": p[3]} for p in PLACES],
        "terrain": terr,
        "totals": {"product": product_totals, "browser": browser},
        "fema_levels_michael": mix,
        "context": context,
        "definitions": {
            "any": "buildings with a FEMA remote-sensing damage record (Affected, Minor, Major or Destroyed)",
            "sev": "buildings recorded as Major or Destroyed",
            "replay": "expected counts use the fitted effect of each building's county, so at the actual track they reproduce the "
                      "recorded counts closely: the model was fitted to this storm (in-sample)",
            "code": "the same buildings with the design era set to 2010-2018 (Florida Building Code), every other attribute unchanged",
            "value": "structure value of the public inventory (USACE NSI), US dollars",
        },
    }
    json.dump(meta, open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)
    for f in sorted(os.listdir(args.out)):
        print(f"  {f:22s} {os.path.getsize(os.path.join(args.out, f)) / 1e3:9.1f} KB")


if __name__ == "__main__":
    main()
