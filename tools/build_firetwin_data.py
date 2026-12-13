"""FireTwin data: the 2018 Camp Fire (Butte County, California) for the wildfire simulator in public/firetwin/.

Writes into public/firetwin/data/:
  meta.json          grid, sources, the documented timeline and wind record, places, product totals
  terrain.bin.gz     int16 elevation in metres on the model grid (row 0 is the southern row)
  fuel.bin.gz        five uint8 layers on the model grid: fuel model, canopy cover, canopy height, canopy base
                     height, canopy bulk density (LANDFIRE 2016 Remap)
  observed.bin.gz    uint8 stage on the model grid: the first dated perimeter that contains each cell
  base.webp          terrain picture for the 3D view: relief shading tinted by fuel type
  cells.json         250 m cells with at least 5 inspected structures: counts, recorded losses, expected losses for
                     a ladder of fire severities, residential structure value
  structures.bin     what the view needs to draw each inspected structure: position, cell, size class and the
                     recorded inspection outcome (public CAL FIRE record). No address, owner or parcel id.
  perimeters.json    the final perimeter and three dated perimeters, simplified

Only aggregates of the model leave this script: no coefficients and no per-structure model output.

Inputs (read-only)
  --src    WildfireVuln project (env WILDFIREVULN_DIR): the `wildfirevuln` package, web/bundle.json, and
           data/processed/dins_structures.csv (CAL FIRE DINS inspections).
  --dem    folder with USGS 3DEP 1 arc-second tiles USGS_1_nYYwXXX.tif (env ECI_DEM_DIR).
  --flood  flood product project (env ECI_FLOOD): data/interim/exposure/residential_stage.parquet, the public
           National Structure Inventory records used for residential structure value.
  --cache  folder for downloads (env ECI_FIRETWIN_CACHE, default tools/.capture/firetwin, not committed):
           LANDFIRE 2016 Remap layers from the public LANDFIRE image services and the dated Camp Fire perimeters
           from the NIFC open-data service. Files already there are reused.

Method
  1. Grid. 60 m cells in the local equirectangular frame of the wildfire product (x = longitude * kx,
     y = latitude * 110540, kx = 111320 * cos(mean latitude of the fire's structures)), so the product's 250 m
     cells are exact rectangles on it.
  2. Terrain and fuels. Elevation is 3DEP resampled bilinearly. LANDFIRE layers are read at the cell centre
     (nearest 30 m pixel). Developed cells (fuel model 91) take the commonest burnable fuel model within two cells
     when at least a third of that neighbourhood burns: houses stand in vegetation there, and the fire must be able
     to pass through a town. A cell that holds an inspected structure always carries a fuel, because buildings
     burn: it takes the commonest burnable model nearby. Other built-up areas, farmland, water and bare ground
     stay unburnable.
  3. Loss tables. As tools/build_hero_wildfire.py: the published model evaluated for every inspected structure of
     the Camp Fire, as built and with the supported mitigation credits, summed to the product's 250 m cells.
     Here the sum is taken for a ladder of fire severities (P = logistic(eta + tau * z_q), tau the fitted
     between-fire spread) and for the Camp Fire's own fitted effect.
  4. Value. Residential structure value (National Structure Inventory) summed to the same cells; a cell with fewer
     than 5 inventory records gets no value.
  5. Observed progression. Each dated perimeter is burned onto the grid; a cell keeps the first one that holds it.

Run:  python tools/build_firetwin_data.py     (numpy, pandas, scipy, rasterio, shapely, pillow, duckdb)
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd
from scipy.ndimage import map_coordinates
from scipy.special import expit
from scipy.stats import norm

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import build_hero_wildfire as hero  # noqa: E402  (the model loader, the hardening rule and the product grid)

EVENT = hero.EVENT
KY = hero.KY
CELL_M = hero.CELL_M
MIN_N = hero.MIN_N

# model grid: south-west corner, cell size, shape
W0, S0 = -121.90, 39.56
DX = 60.0
COLS, ROWS = 827, 700

IGNITION = {"lon": -121.43722, "lat": 39.81028,
            "about": "Origin of the fire above Poe Dam, under the transmission line on the north side of the North Fork "
                     "Feather River (coordinates as given for the fire in the Wikipedia article, 39°48'37\"N 121°26'14\"W)."}
PLACES = [  # coordinates from the Wikipedia page of each place
    ("Paradise", -121.62194, 39.75972), ("Magalia", -121.58333, 39.83333), ("Concow", -121.51444, 39.73722),
    ("Pulga", -121.44861, 39.80306), ("Butte Creek Canyon", -121.70722, 39.74417), ("Stirling City", -121.52806, 39.90778),
    ("Yankee Hill", -121.52222, 39.70361), ("Chico", -121.83556, 39.74000),
]
SEVERITY_PCT = [10, 25, 50, 75, 90, 95, 99]

LF_URL = "https://lfps.usgs.gov/arcgis/rest/services/Landfire_LF2016/LF2016_{layer}_CONUS/ImageServer/exportImage?"
LF_BOX = (-121.91, 39.55, 2000, 1340, 0.0003)        # west, south, columns, rows, pixel in degrees
LF_LAYERS = ["FBFM40", "CC", "CH", "CBH", "CBD"]
GEOMAC_URL = ("https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/"
              "Historic_Geomac_Perimeters_2018/FeatureServer/0/query?")
GEOMAC_QUERY = {"where": "incidentname='CAMP' AND uniquefireidentifier='2018-CABTU-016737'",
                "outFields": "incidentname,perimeterdatetime,gisacres", "outSR": "4326", "geometryPrecision": "5",
                "orderByFields": "perimeterdatetime", "f": "geojson"}
# dated perimeters used as the observed progression: stamp as stored by the service (local time written as UTC)
STAGES = [("2018-11-08T17:54", "8 Nov, 17:54"), ("2018-11-09T00:00", "9 Nov, 00:00"), ("2018-11-09T19:02", "9 Nov, 19:02")]

FUEL_TINT = {  # muted natural tints by fuel type, for the terrain picture
    "GR": (150, 142, 98), "GS": (126, 128, 90), "SH": (98, 108, 80), "TU": (64, 86, 64), "TL": (54, 78, 62),
    "SB": (92, 86, 72), 91: (128, 124, 118), 92: (205, 205, 205), 93: (144, 138, 106), 98: (58, 82, 102), 99: (138, 134, 126),
}


def fuel_group(code: int):
    if 101 <= code <= 109:
        return "GR"
    if 121 <= code <= 124:
        return "GS"
    if 141 <= code <= 149:
        return "SH"
    if 161 <= code <= 165:
        return "TU"
    if 181 <= code <= 189:
        return "TL"
    if 201 <= code <= 204:
        return "SB"
    return code


def fetch(url: str, path: str, what: str):
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return
    print("fetching", what)
    req = urllib.request.Request(url, headers={"User-Agent": "eci-site-tools"})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
        f.write(r.read())


def landfire(cache: str, lon: np.ndarray, lat: np.ndarray) -> dict:
    """The five LANDFIRE layers at the cell centres (nearest pixel)."""
    import rasterio
    w, s, nc, nr, res = LF_BOX
    out = {}
    for layer in LF_LAYERS:
        path = os.path.join(cache, f"lf2016_{layer}.tif")
        q = {"bbox": f"{w},{s},{w + nc * res},{s + nr * res}", "bboxSR": "4326", "imageSR": "4326", "size": f"{nc},{nr}",
             "format": "tiff", "pixelType": "S16", "noData": "-9999", "interpolation": "RSP_NearestNeighbor", "f": "image"}
        fetch(LF_URL.format(layer=layer) + urllib.parse.urlencode(q), path, f"LANDFIRE 2016 {layer}")
        with rasterio.open(path) as r:
            a = r.read(1)
            assert abs(r.res[0] - res) < 1e-9 and abs(r.bounds.left - w) < 1e-6, f"unexpected grid in {path}"
            ci = np.clip(np.floor((lon - r.bounds.left) / r.res[0]).astype(int), 0, r.width - 1)
            ri = np.clip(np.floor((r.bounds.top - lat) / r.res[1]).astype(int), 0, r.height - 1)
            out[layer] = a[ri[:, None], ci[None, :]]
    return out


def elevation(dem_dir: str, lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    import rasterio
    tiles = {}
    z = np.zeros((len(lat), len(lon)), "float64")
    lo2, la2 = np.meshgrid(lon, lat)
    key = np.floor(la2).astype(int) * 1000 + np.ceil(-lo2).astype(int)
    for k in np.unique(key):
        la, lo = int(k // 1000) + 1, int(k % 1000)
        path = os.path.join(dem_dir, f"USGS_1_n{la:02d}w{lo:03d}.tif")
        assert os.path.exists(path), f"missing 3DEP tile {path}"
        with rasterio.open(path) as r:
            a = r.read(1).astype("float64")
            m = key == k
            col = (lo2[m] - r.bounds.left) / r.res[0] - 0.5
            row = (r.bounds.top - la2[m]) / r.res[1] - 0.5
            z[m] = map_coordinates(a, [row, col], order=1, mode="nearest")
            tiles[os.path.basename(path)] = True
    return z, sorted(tiles)


def infill_developed(fuel: np.ndarray):
    """Developed cells take the commonest burnable model nearby where enough of the neighbourhood burns."""
    out = fuel.copy()
    burn = fuel > 100
    rows, cols = fuel.shape
    R = 2
    need = ((2 * R + 1) ** 2 - 1) // 3
    idx = np.argwhere(fuel == 91)
    changed = 0
    for r, c in idx:
        r0, r1, c0, c1 = max(0, r - R), min(rows, r + R + 1), max(0, c - R), min(cols, c + R + 1)
        w = fuel[r0:r1, c0:c1][burn[r0:r1, c0:c1]]
        if len(w) >= need:
            v, n = np.unique(w, return_counts=True)
            out[r, c] = v[np.argmax(n)]
            changed += 1
    return out, changed, int(len(idx))


def terrain_picture(z2: np.ndarray, fuel: np.ndarray, kx: float, path: str):
    """Relief shading at twice the grid resolution, tinted by fuel type."""
    from PIL import Image
    h, w = z2.shape
    gy, gx = np.gradient(z2)                       # rows run south to north here
    gx, gy = gx / (DX / 2), gy / (DX / 2)
    zf = 1.5
    n_ = np.sqrt((zf * gx) ** 2 + (zf * gy) ** 2 + 1.0)
    nx, ny, nz = -zf * gx / n_, -zf * gy / n_, 1.0 / n_
    shade = np.zeros_like(z2)
    for az, wt in ((315, 0.55), (270, 0.15), (0, 0.15), (225, 0.15)):
        a, alt = np.radians(az), np.radians(45.0)
        shade += wt * np.clip(nx * np.sin(a) * np.cos(alt) + ny * np.cos(a) * np.cos(alt) + nz * np.sin(alt), 0, 1)
    tone = np.clip(0.62 + 1.5 * (shade - np.sin(np.radians(45.0))), 0.18, 1.25)
    f2 = np.repeat(np.repeat(fuel, 2, axis=0), 2, axis=1)
    rgb = np.zeros((h, w, 3), "float64")
    for code in np.unique(f2):
        rgb[f2 == code] = FUEL_TINT.get(fuel_group(int(code)), (120, 120, 112))
    # soften the 60 m steps between fuel types
    from scipy.ndimage import uniform_filter
    for k in range(3):
        rgb[:, :, k] = uniform_filter(rgb[:, :, k], size=3, mode="nearest")
    rgb = np.clip(rgb * tone[:, :, None], 0, 255).round().astype("uint8")
    img = Image.fromarray(rgb[::-1])               # north at the top of the picture
    for q in (86, 82, 78, 74, 70):
        img.save(path, "WEBP", quality=q, method=6)
        if os.path.getsize(path) <= 900_000:
            break
    return {"file": "base.webp", "width": w, "height": h, "quality": q}


def rings_of(geom, tol=0.0005, min_area=4e-6):
    from shapely.geometry import shape
    g = shape(geom) if isinstance(geom, dict) else geom
    g = g.buffer(0).simplify(tol, preserve_topology=True)
    rings = []
    for p in getattr(g, "geoms", [g]):
        if p.area < min_area:
            continue
        rings.append([[round(x, 4), round(y, 4)] for x, y in p.exterior.coords])
    return rings


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.environ.get("WILDFIREVULN_DIR", os.path.join("..", "wildfirevuln")))
    ap.add_argument("--dem", default=os.environ.get("ECI_DEM_DIR", os.path.join("..", "flood-risk-atlas", "data", "raw", "dem3dep_1as")))
    ap.add_argument("--flood", default=os.environ.get("ECI_FLOOD", os.path.join("..", "flood-risk-atlas")))
    ap.add_argument("--cache", default=os.environ.get("ECI_FIRETWIN_CACHE", os.path.join(HERE, ".capture", "firetwin")))
    ap.add_argument("--out", default=os.path.join(PROJECT, "public", "firetwin", "data"))
    args = ap.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)
    sys.path.insert(0, args.src)
    from wildfirevuln import product
    import rasterio.features
    from affine import Affine
    from shapely.geometry import shape

    # ---- the product model on the Camp Fire's structures
    bundle = json.load(open(os.path.join(args.src, "web", "bundle.json"), encoding="utf-8"))
    spec = bundle["spec"]
    model = hero.load_model(bundle)
    tau = float(np.sqrt(model.tau2))
    d = pd.read_csv(os.path.join(args.src, "data", "processed", "dins_structures.csv"), low_memory=False)
    raw = d[d.event == EVENT].reset_index(drop=True)
    graded = product.apply(raw, spec)
    u = float(model.events[EVENT])
    eta_b = model.linpred(graded)
    eta_h, _ = hero.harden(model, raw, graded)
    z_q = norm.ppf(np.array(SEVERITY_PCT) / 100.0)
    shifts = np.append(tau * z_q, u)                                  # last column: the Camp Fire's own effect
    pb = expit(eta_b[:, None] + shifts[None, :])
    ph = expit(eta_h[:, None] + shifts[None, :])
    assert (ph <= pb + 1e-12).all()
    own_pct = float(norm.cdf(u / tau) * 100)

    lat0 = float(raw.lat.mean())
    kx = 111320.0 * np.cos(np.radians(lat0))
    lon = W0 + (np.arange(COLS) + 0.5) * DX / kx
    lat = S0 + (np.arange(ROWS) + 0.5) * DX / KY
    east, north = W0 + COLS * DX / kx, S0 + ROWS * DX / KY

    # ---- cells of the product
    ix = np.floor(raw.lon.to_numpy() * kx / CELL_M).astype(int)
    iy = np.floor(raw.lat.to_numpy() * KY / CELL_M).astype(int)
    g = pd.DataFrame({"ix": ix, "iy": iy, "b": raw.burnt.to_numpy()})
    key = g.ix.astype(np.int64) * 100000 + g.iy
    grp = g.groupby(["ix", "iy"]).agg(n=("b", "size"), b=("b", "sum")).reset_index()
    grp = grp[grp.n >= MIN_N].reset_index(drop=True)
    cell_of = {(int(r.ix), int(r.iy)): k for k, r in enumerate(grp.itertuples())}
    sidx = np.array([cell_of.get((int(a), int(b)), -1) for a, b in zip(ix, iy)])
    n_fine = len(grp)
    # Structures in cells with fewer than 5 are gathered into coarser units, so that every structure counts and no
    # published unit has fewer than 5: 1 km blocks first, then 4 km blocks, then one unit for the scattered rest.
    coarse_of, levels = {}, [0] * n_fine
    for level, f in ((1, 4), (2, 16)):
        left = np.flatnonzero(sidx < 0)
        blocks = pd.Series(list(zip(ix[left] // f, iy[left] // f)))
        counts = blocks.value_counts()
        for blk in counts[counts >= MIN_N].index:
            coarse_of[(level, int(blk[0]), int(blk[1]))] = n_fine + len(coarse_of)
            levels.append(level)
        sidx[left] = [coarse_of.get((level, int(a), int(b)), -1) for a, b in blocks]
    left = np.flatnonzero(sidx < 0)
    if len(left) >= MIN_N:
        sidx[left] = n_fine + len(coarse_of)
        levels.append(3)
    elif len(left):                                                   # a handful: join the nearest coarse unit
        cu = np.flatnonzero(np.array(levels) > 0)
        for i in left:
            members = [np.flatnonzero(sidx == k)[0] for k in cu]
            dist = [np.hypot((raw.lon[i] - raw.lon[m]) * kx, (raw.lat[i] - raw.lat[m]) * KY) for m in members]
            sidx[i] = cu[int(np.argmin(dist))]
    ncell = len(levels)
    assert (sidx >= 0).all() and np.bincount(sidx, minlength=ncell).min() >= MIN_N

    def unit_of(a: int, b: int):
        k = cell_of.get((a, b))
        if k is None:
            k = coarse_of.get((1, a // 4, b // 4))
        if k is None:
            k = coarse_of.get((2, a // 16, b // 16))
        return k
    sum_b = np.zeros((ncell, pb.shape[1]))
    sum_h = np.zeros((ncell, pb.shape[1]))
    np.add.at(sum_b, sidx, pb)
    np.add.at(sum_h, sidx, ph)
    n_unit = np.bincount(sidx, minlength=ncell)
    obs_unit = np.bincount(sidx, weights=raw.burnt.to_numpy(), minlength=ncell).astype(int)
    lon_unit = np.bincount(sidx, weights=raw.lon.to_numpy(), minlength=ncell) / n_unit
    lat_unit = np.bincount(sidx, weights=raw.lat.to_numpy(), minlength=ncell) / n_unit

    # residential structure value from the public inventory, on the same cells
    import duckdb
    pq = os.path.join(args.flood, "data", "interim", "exposure", "residential_stage.parquet").replace("\\", "/")
    nsi = duckdb.execute(
        f"select x, y, val_struct from read_parquet('{pq}') where x between {W0} and {east} and y between {S0} and {north}").df()
    nix = np.floor(nsi.x.to_numpy() * kx / CELL_M).astype(int)
    niy = np.floor(nsi.y.to_numpy() * KY / CELL_M).astype(int)
    val = np.zeros(ncell)
    cnt = np.zeros(ncell, int)
    for a, b, v in zip(nix, niy, nsi.val_struct.to_numpy()):
        k = unit_of(int(a), int(b))
        if k is not None:
            val[k] += v
            cnt[k] += 1

    def nearest_place(lo, la):
        best, bd = "Other", 6000.0
        for name, plo, pla in PLACES:
            dist = np.hypot((lo - plo) * kx, (la - pla) * KY)
            if dist < bd:
                best, bd = name, dist
        return best

    rows = []
    for k in range(ncell):
        if k < n_fine:                                                # a 250 m cell: its centre
            r = grp.iloc[k]
            clon, clat = (r.ix + 0.5) * CELL_M / kx, (r.iy + 0.5) * CELL_M / KY
        else:                                                         # a coarser unit: the mean position of its structures
            clon, clat = lon_unit[k], lat_unit[k]
        rows.append([round(float(clon), 5), round(float(clat), 5), int(n_unit[k]), int(obs_unit[k]),
                     [round(float(v), 2) for v in sum_b[k]], [round(float(v), 2) for v in sum_h[k]],
                     int(round(val[k] / 1000.0)) if cnt[k] >= MIN_N else None, nearest_place(clon, clat), levels[k],
                     int(cnt[k]) if cnt[k] >= MIN_N else None])
    tot_base, tot_hard = float(pb[:, -1].sum()), float(ph[:, -1].sum())
    totals = {"n": int(len(raw)), "obs_destroyed": int(raw.burnt.sum()), "exp_base": round(tot_base, 1), "exp_hardened": round(tot_hard, 1),
              "units": ncell, "cells_250m": n_fine, "structures_in_250m_cells": int(grp.n.sum()),
              "coarser_units": ncell - n_fine, "structures_in_coarser_units": int(len(raw) - grp.n.sum()),
              "units_exp_base": round(float(sum_b[:, -1].sum()), 1), "units_exp_hardened": round(float(sum_h[:, -1].sum()), 1),
              "units_obs_destroyed": int(obs_unit.sum()),
              "value_usd": int(round(val[cnt >= MIN_N].sum())), "cells_with_value": int((cnt >= MIN_N).sum()),
              "inventory_records": int(cnt.sum())}
    assert totals["n"] == 18666 and totals["obs_destroyed"] == 14518, totals
    assert abs(tot_base - 14516.9) < 0.6 and abs(tot_hard - 11062.2) < 0.6, (tot_base, tot_hard)
    print("product totals:", totals, "| Camp effect at severity percentile", round(own_pct, 1))
    cells = {"min_structures": MIN_N, "cell_m": CELL_M, "m_per_deg_lon": round(kx, 3), "m_per_deg_lat": KY,
             "severity_pct": SEVERITY_PCT, "own_effect_pct": round(own_pct, 1),
             "fields": ["lon", "lat", "n", "obs_destroyed", "exp_base", "exp_hardened", "value_kusd", "place", "level", "inventory_n"],
             "about": ("exp_base and exp_hardened are lists: the expected number destroyed at each severity percentile of "
                       "severity_pct, then at the Camp Fire's own fitted effect (the last entry). value_kusd is residential "
                       "structure value from the public structure inventory, in thousand dollars, or null where the cell "
                       "has fewer than 5 inventory records; inventory_n is the number of those records. level 0 is a 250 m cell of the product; structures in cells with fewer than 5 "
                       "are gathered into coarser units so that every structure counts: level 1 is a 1 km block, 2 a 4 km block, "
                       "3 the scattered rest. lon, lat are the cell centre (level 0) or the mean position of the unit's structures."),
             "rows": rows}
    json.dump(cells, open(os.path.join(args.out, "cells.json"), "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)

    # ---- structures for the view: position, cell, size class, recorded outcome
    size = raw.struct.map({"sfr_1": 0, "sfr_2": 1, "mobile": 2, "motorhome": 2, "multi": 3}).fillna(4).astype(int).to_numpy()
    sx = np.clip(np.round((raw.lon.to_numpy() - W0) * kx), 0, 65535).astype("<u2")
    sy = np.clip(np.round((raw.lat.to_numpy() - S0) * KY), 0, 65535).astype("<u2")
    flags = (raw.damage.to_numpy().astype(int) & 7) | ((raw.asset.to_numpy() == "residential").astype(int) << 3) | (size << 4)
    rec = np.zeros(len(raw), dtype=[("x", "<u2"), ("y", "<u2"), ("cell", "<u2"), ("flags", "u1")])
    rec["x"], rec["y"], rec["cell"], rec["flags"] = sx, sy, sidx, flags
    order = np.lexsort((sx, sy))                                       # by position, not in inspection order
    rec[order].tofile(os.path.join(args.out, "structures.bin"))

    # ---- terrain and fuels
    z, tiles = elevation(args.dem, lon, lat)
    lf = landfire(args.cache, lon, lat)
    fuel_raw = np.where(lf["FBFM40"] < 0, 99, lf["FBFM40"]).astype(int)
    fuel, n_infill, n_dev = infill_developed(fuel_raw)
    # A cell that holds an inspected structure always carries a fuel: buildings burn. It takes the commonest
    # burnable model within a growing neighbourhood (up to 6 cells), or timber with understory if there is none.
    s_cells = np.unique(np.clip(np.floor(sy / DX).astype(int), 0, ROWS - 1) * COLS + np.clip(np.floor(sx / DX).astype(int), 0, COLS - 1))
    n_built = 0
    for c in s_cells:
        r, q = divmod(int(c), COLS)
        if fuel[r, q] > 100:
            continue
        pick = 165
        for R in range(1, 7):
            w = fuel_raw[max(0, r - R):r + R + 1, max(0, q - R):q + R + 1]
            w = w[w > 100]
            if len(w):
                v, cnt_ = np.unique(w, return_counts=True)
                pick = int(v[np.argmax(cnt_)])
                break
        fuel[r, q] = pick
        n_built += 1
    cc = np.clip(lf["CC"], 0, 100)
    ch = np.clip(np.round(lf["CH"] / 10.0), 0, 255)                    # metres
    cbh = np.clip(lf["CBH"], 0, 255)                                   # decimetres
    cbd = np.clip(lf["CBD"], 0, 255)                                   # hundredths of kg per cubic metre
    with gzip.open(os.path.join(args.out, "terrain.bin.gz"), "wb", compresslevel=9) as f:
        f.write(np.round(z).astype("<i2").tobytes())
    with gzip.open(os.path.join(args.out, "fuel.bin.gz"), "wb", compresslevel=9) as f:
        for a in (fuel, cc, ch, cbh, cbd):
            f.write(a.astype("u1").tobytes())
    codes, counts = np.unique(fuel, return_counts=True)
    lon2 = W0 + (np.arange(COLS * 2) + 0.5) * DX / 2 / kx
    lat2 = S0 + (np.arange(ROWS * 2) + 0.5) * DX / 2 / KY
    z2, _ = elevation(args.dem, lon2, lat2)
    picture = terrain_picture(z2, fuel, kx, os.path.join(args.out, "base.webp"))

    # ---- perimeters: final (from the hero file) and dated (NIFC archive of GeoMAC)
    gpath = os.path.join(args.cache, "geomac_camp.geojson")
    fetch(GEOMAC_URL + urllib.parse.urlencode(GEOMAC_QUERY), gpath, "dated Camp Fire perimeters (NIFC open data)")
    gj = json.load(open(gpath, encoding="utf-8"))
    by_stamp = {pd.Timestamp(f["properties"]["perimeterdatetime"], unit="ms").strftime("%Y-%m-%dT%H:%M"): f for f in gj["features"]}
    final = max(gj["features"], key=lambda f: (f["properties"]["perimeterdatetime"], f["properties"]["gisacres"]))
    tr = Affine(DX / kx, 0, W0, 0, -DX / KY, north)                    # north-up raster for burning polygons in
    stage = np.zeros((ROWS, COLS), "u1")
    perims = []
    chosen = [(s, lab, by_stamp[s]) for s, lab in STAGES] + [("final", "Final, 25 Nov", final)]
    for k, (stamp, label, feat) in reversed(list(enumerate(chosen))):
        mask = rasterio.features.rasterize([(shape(feat["geometry"]).buffer(0), 1)], out_shape=(ROWS, COLS), transform=tr,
                                           fill=0, dtype="uint8")[::-1]
        stage[mask == 1] = k + 1
    for k, (stamp, label, feat) in enumerate(chosen):
        acres = float(feat["properties"]["gisacres"])
        perims.append({"id": stamp, "label": label, "stage": k + 1, "acres": round(acres),
                       "cells": int((stage > 0)[stage <= k + 1].sum()) if True else 0,
                       "rings": rings_of(feat["geometry"])})
        perims[-1]["cells"] = int(((stage > 0) & (stage <= k + 1)).sum())
    with gzip.open(os.path.join(args.out, "observed.bin.gz"), "wb", compresslevel=9) as f:
        f.write(stage.tobytes())
    json.dump({"about": "Perimeters of the Camp Fire from the NIFC archive of GeoMAC perimeters for 2018, simplified. "
                        "Stamps are local time as stored by the archive.", "perimeters": perims},
              open(os.path.join(args.out, "perimeters.json"), "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)

    # how many inspected structures each dated perimeter holds, for the checks in the app
    s_col = np.clip(np.floor(sx / DX).astype(int), 0, COLS - 1)
    s_row = np.clip(np.floor(sy / DX).astype(int), 0, ROWS - 1)
    s_stage = stage[s_row, s_col]

    meta = {
        "name": "FireTwin", "event": "Camp Fire", "date": "2018-11-08", "place": "Butte County, California",
        "timezone": "PST (UTC-8)", "start_clock": "06:20",
        "grid": {"west": W0, "south": S0, "east": round(east, 6), "north": round(north, 6), "cols": COLS, "rows": ROWS, "cell_m": DX,
                 "m_per_deg_lon": round(kx, 3), "m_per_deg_lat": KY, "row0": "south",
                 "about": "Local equirectangular frame of the wildfire product: x = (lon - west) * m_per_deg_lon, "
                          "y = (lat - south) * m_per_deg_lat. Layers are stored row by row from the southern row."},
        "elevation": {"min_m": int(z.min()), "max_m": int(z.max()), "tiles": tiles},
        "fuel": {"layers": ["fuel_model", "canopy_cover_pct", "canopy_height_m", "canopy_base_height_dm", "canopy_bulk_density_x100"],
                 "codes": {str(int(c)): int(n) for c, n in zip(codes, counts)},
                 "developed_cells": n_dev, "developed_cells_made_burnable": n_infill, "cells_with_structures_given_a_fuel": n_built},
        "picture": picture,
        "ignition": IGNITION,
        "places": [{"name": n, "lon": lo, "lat": la} for n, lo, la in PLACES],
        "record": {
            "about": "Times and winds as documented for the fire. The app shows the same list in its model notes.",
            "timeline": [
                {"clock": "06:20", "what": "Fire first seen under the transmission line above Poe Dam"},
                {"clock": "06:44", "what": "First engine on scene reports about 35 mph of sustained wind on the fire"},
                {"clock": "07:25", "what": "Buildings in Concow begin to burn"},
                {"clock": "07:44", "what": "Spot fires begin inside Paradise, ahead of the front"},
                {"clock": "08:30", "what": "Main fire front reaches the eastern edge of Paradise"},
                {"clock": "10:45", "what": "About 20,000 acres burned"},
                {"clock": "13:00", "what": "Wind slackens enough for air tankers to work"},
                {"clock": "18:00", "what": "Nearly 55,000 acres burned; the fire has run about 17 miles"},
            ],
            "wind": {"station": "Jarbo Gap remote automated weather station",
                     "at_0400": {"sustained_mph": 32, "gust_mph": 52}, "at_ignition": {"sustained_mph": 18, "gust_mph": 40, "from": "north-east"},
                     "relative_humidity_pct": 23},
        },
        "product": {"totals": totals, "severity_pct": SEVERITY_PCT, "own_effect_pct": round(own_pct, 1),
                    "hardening": "Supported mitigation credits only: built 2008 or later (Chapter 7A), enclosed eaves, vent mesh of "
                                 "1/8 inch or finer, no wood roof. A credit is applied only where it lowers a structure's modelled probability.",
                    "value": "Residential structure value from the National Structure Inventory, August 2025 price level, summed to the "
                             "product's 250 m cells; cells with fewer than 5 inventory records carry no value. Land is not valued."},
        "stages": [{"stage": p["stage"], "label": p["label"], "acres": p["acres"], "cells": p["cells"],
                    "structures": int(((s_stage > 0) & (s_stage <= p["stage"])).sum())} for p in perims],
        "sources": [
            {"name": "USGS 3DEP elevation, 1 arc-second", "url": "https://www.usgs.gov/3d-elevation-program"},
            {"name": "LANDFIRE 2016 Remap (LF 2.0.0): 40 fire behaviour fuel models, canopy cover, height, base height and bulk density",
             "url": "https://landfire.gov/"},
            {"name": "CAL FIRE damage inspections (DINS)", "url": "https://www.fire.ca.gov/"},
            {"name": "NIFC open data: archive of GeoMAC fire perimeters, 2018", "url": "https://data-nifc.opendata.arcgis.com/"},
            {"name": "National Structure Inventory (US Army Corps of Engineers)", "url": "https://www.hec.usace.army.mil/confluence/nsi"},
            {"name": "NIST Technical Note 2135, A Case Study of the Camp Fire: Fire Progression Timeline", "url": "https://doi.org/10.6028/NIST.TN.2135"},
            {"name": "NIST Technical Note 2252, A Case Study of the Camp Fire: Notification, Evacuation, Traffic, and Temporary Refuge Areas",
             "url": "https://doi.org/10.6028/NIST.TN.2252"},
            {"name": "National Weather Service, Service Assessment: November 2018 Camp Fire",
             "url": "https://www.weather.gov/media/publications/assessments/sa1162SignedReport.pdf"},
            {"name": "Wikipedia, Camp Fire (2018): the compiled timeline read for this build, which cites the reports above",
             "url": "https://en.wikipedia.org/wiki/Camp_Fire_(2018)"},
            {"name": "Scott and Burgan (2005), Standard Fire Behavior Fuel Models, USDA Forest Service RMRS-GTR-153",
             "url": "https://doi.org/10.2737/RMRS-GTR-153"},
        ],
        "files": {f: os.path.getsize(os.path.join(args.out, f)) for f in
                  ("terrain.bin.gz", "fuel.bin.gz", "observed.bin.gz", "base.webp", "cells.json", "structures.bin", "perimeters.json")},
    }
    json.dump(meta, open(os.path.join(args.out, "meta.json"), "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)
    for f in sorted(os.listdir(args.out)):
        print(f"{os.path.getsize(os.path.join(args.out, f)) / 1e3:9.1f} KB  {f}")
    print("fuel models:", meta["fuel"]["codes"])
    print("developed cells:", n_dev, "made burnable:", n_infill, "| cells with structures given a fuel:", n_built)
    print("stages:", meta["stages"])
    print("levels:", {lv: levels.count(lv) for lv in sorted(set(levels))})


if __name__ == "__main__":
    main()
