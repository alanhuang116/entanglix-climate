"""Hurricane tab of the home-page hero: Hurricane Michael (2018) replayed with the HurricaneVuln models.

Writes public/data/hero/hurricane.json and the "hurricane" block of public/data/hero/curves.json.
Only aggregates are written: 0.01-degree cells with at least 5 buildings, totals and time series. No building
records and no model coefficients leave this script.

Inputs (read-only)
  --src     HurricaneVuln project folder (env HURRICANEVULN_DIR). Used: the `hurricanevuln` package,
            web/bundle.json (fitted coefficients `frag`, product `spec`, parity cases `frag_cases`),
            data/processed/fragility.csv (130,744 buildings in Michael's FEMA-assessed footprint: location,
            attributes, structure value, observed damage) and data/raw/hurdat2_atlantic.txt (NOAA best track).
  --states  Census cartographic boundaries cb_2023_us_state_500k.zip (env ECI_STATES_ZIP). Downloaded once into
            the system temp folder when the file is missing.
  --nlcd    Annual NLCD land cover GeoTIFF (env ECI_NLCD_TIF), optional: adds the bays and lakes that the Census
            polygons count as land. Without it the coast block has no "water" list.

Method
  1. Models. The package's own classes (hurricanevuln.model.Design / GroupLogit) are filled with the coefficients
     of web/bundle.json, so probabilities are the portal's. The 25 parity cases of the bundle must reproduce.
  2. Wind. hurricanevuln.windfield: Holland (1980) profile scaled to the best-track intensity, plus half the
     forward speed on the right of the motion, on the 15-minute interpolated track. The wind at every building is
     evaluated step by step with the package's formula; its running maximum is the "peak wind so far". The final
     peak must equal the wind_ms column of fragility.csv.
  3. Probabilities. P(any visible damage) and P(destroyed) = P(any) * P(destroyed | damaged) for every building at
     its peak wind so far, in two variants:
       exp_*      replay: the fitted effect of the building's own county (the assessment unit) is used, which is
                  what the model says about this storm. Totals reproduce the recorded counts closely because the
                  model was fitted to this storm.
       exp_*_new  portal: the county effect is unknown and integrated out (24-node Gauss-Hermite), exactly what
                  the public portal shows for a building in a storm the model has not seen.
     Observed: damage > 0 = FEMA remote-sensing level Affected, Minor, Major or Destroyed; "destroyed"
     (damage == 2) = FEMA level Major or Destroyed.
  4. Cells: floor(lon / 0.01), floor(lat / 0.01); cells with fewer than 5 buildings are dropped (their buildings
     still count in totals and series).
  5. Coast: Florida, Alabama and Georgia from the Census file, clipped to the frame and simplified; state borders
     are the shared boundaries of the three states; inland water is NLCD open water inside the land polygons.
  6. Curves: one archetype, the portal's computation (county effect integrated out), wind 30-75 m/s.

Run:  python tools/build_hero_hurricane.py     (numpy, pandas, scipy, shapely, geopandas with pyogrio)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import urllib.request

import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
OUT_DIR = os.path.join(PROJECT, "public", "data", "hero")
STATES_URL = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_500k.zip"

LANDFALL_UTC = "2018-10-10 17:30"        # best-track landfall record (identifier L): 30.0N 85.5W, 140 kt
BBOX = (-87.5, 28.9, -82.5, 31.6)        # w, s, e, n: 16:10 on an equirectangular map with its standard parallel at mid-latitude
CELL = 0.01
MIN_N = 5
TRACK_H = (-18.0, 12.0)                  # track steps published, hours relative to landfall
SERIES_H = (-12.0, 10.0)                 # time series window
HURRICANE_MS = 64 * 0.514444             # 64 kt, hurricane force
INFLOW_DEG = 20.0                        # display convention of the portal's wind animation (not part of the speed formula)
PLACES = [["Panama City", 30.159, -85.660], ["Mexico Beach", 29.948, -85.420], ["Tallahassee", 30.438, -84.281],
          ["Pensacola", 30.421, -87.217], ["Albany, GA", 31.578, -84.156], ["Marianna", 30.774, -85.227],
          ["Port St. Joe", 29.812, -85.303], ["Apalachicola", 29.726, -84.983]]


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


def predict(m_any, m_des, d, group_known):
    pa = m_any.predict(d, group_known=group_known)
    return pa, pa * m_des.predict(d, group_known=group_known)


def step_parameters(track):
    """Per-step parameters of the wind field, from the package's helpers (same as windfield.peak_wind)."""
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
    """Sustained wind (m/s) and bearing of the site from the centre at step i: the formula of windfield.peak_wind."""
    dy = (lat_r - P["clat"][i]) * P["R"]
    dx = (lon_r - P["clon"][i]) * P["R"] * np.cos(P["clat"][i])
    r = np.maximum(np.hypot(dx, dy), 0.5)
    phi = np.arctan2(dx, dy)
    x = (P["rm"][i] / r) ** P["b"][i]
    v = (P["vsym"][i] + 0.5 * P["vt"][i] * np.cos(phi - P["head"][i] - np.pi / 2)) * np.sqrt(x * np.exp(1.0 - x))
    return v, phi


def states_zip(path):
    if path and os.path.exists(path):
        return path
    cache = os.path.join(tempfile.gettempdir(), "eci_tools_cache")
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, os.path.basename(STATES_URL))
    if not os.path.exists(path):
        print("downloading", STATES_URL)
        urllib.request.urlretrieve(STATES_URL, path)
    return path


def flat(g):
    """Simple parts of any geometry, collections unpacked."""
    if hasattr(g, "geoms"):
        for p in g.geoms:
            yield from flat(p)
    elif not g.is_empty:
        yield g


def inland_water(nlcd, land, min_km2=4.0):
    """Bays and lakes inside the Census land polygons: NLCD open water (class 11) read at 240 m."""
    import rasterio
    from pyproj import Transformer
    from rasterio.features import shapes
    from rasterio.warp import transform_bounds
    from rasterio.windows import from_bounds
    from shapely import intersection, transform, union_all
    from shapely.geometry import shape

    with rasterio.open(nlcd) as src:
        bounds = transform_bounds("EPSG:4326", src.crs, *BBOX, densify_pts=21)
        win = from_bounds(*bounds, transform=src.transform).round_offsets().round_lengths()
        h, w = int(win.height // 8), int(win.width // 8)
        a = src.read(1, window=win, out_shape=(h, w))
        tf = src.window_transform(win) * rasterio.Affine.scale(win.width / w, win.height / h)
        to_lonlat = Transformer.from_crs(src.crs, "EPSG:4326", always_xy=True).transform
    mask = a == 11
    polys = [shape(g) for g, _ in shapes(mask.astype("uint8"), mask=mask, transform=tf)]
    polys = [transform(p, lambda c: np.column_stack(to_lonlat(c[:, 0], c[:, 1])))
             for p in polys if p.area >= min_km2 * 1e6]
    return intersection(union_all(polys), land)


def coast(path, nlcd="", budget_bytes=80_000):
    """Land rings, state borders and inland water inside BBOX, simplified until the block fits the byte budget."""
    import geopandas as gpd
    from shapely import box, intersection, line_merge, union_all
    from shapely.geometry import MultiLineString

    st = gpd.read_file("zip://" + path)
    st = st[st.STUSPS.isin(["FL", "AL", "GA"])].to_crs(4326)
    clip = box(*BBOX)
    geoms = {r.STUSPS: r.geometry for r in st.itertuples()}
    land = intersection(union_all(list(geoms.values())), clip)
    shared = []
    for a, b in (("FL", "AL"), ("FL", "GA"), ("AL", "GA")):
        both = intersection(intersection(geoms[a].boundary, geoms[b].boundary), clip)
        shared += [p for p in flat(both) if p.geom_type == "LineString"]
    border = line_merge(MultiLineString(shared))

    water = inland_water(nlcd, land) if nlcd and os.path.exists(nlcd) else None

    def rings(g, tol, min_area=2e-5):              # 2e-5 square degrees: islets under about 0.2 km2
        g = g.simplify(tol, preserve_topology=True)
        out = []
        for p in flat(g):
            if p.is_empty:
                continue
            if p.geom_type == "Polygon":
                if p.area < min_area:
                    continue
                c = p.exterior.coords
            elif p.geom_type == "LineString":
                c = p.coords
            else:
                continue
            ring = [[round(x, 3), round(y, 3)] for x, y in c]
            ring = [q for k, q in enumerate(ring) if k == 0 or q != ring[k - 1]]
            if len(ring) >= 2:
                out.append(ring)
        return out

    for tol in (0.001, 0.0015, 0.002, 0.003, 0.004, 0.005, 0.006, 0.008, 0.010, 0.013, 0.016):
        block = {"land": rings(land, tol), "borders": rings(border, tol)}
        if water is not None:
            block["water"] = rings(water, max(tol, 0.002), min_area=3.5e-4)     # bays and lakes over about 4 km2
        size = len(json.dumps(block, separators=(",", ":")))
        if size <= budget_bytes:
            break
    block["source"] = ("land and borders: US Census Bureau cartographic boundary file cb_2023_us_state_500k (FL, AL, GA), "
                       "holes dropped; the Census polygons count bays as land, so water (when present) lists bays and "
                       "lakes inside them, from Annual NLCD 2024 open water at 240 m: draw it over the land")
    block["simplify_deg"] = tol
    print(f"coast: {len(block['land'])} land rings, {len(block['borders'])} border lines, "
          f"{len(block.get('water', []))} water rings, tolerance {tol}, {size / 1e3:.0f} KB")
    return block


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.environ.get("HURRICANEVULN_DIR", os.path.join("..", "hurricanevuln")))
    ap.add_argument("--states", default=os.environ.get("ECI_STATES_ZIP", ""))
    ap.add_argument("--nlcd", default=os.environ.get(
        "ECI_NLCD_TIF", os.path.join("..", "flood-risk-atlas", "data", "raw", "nlcd", "LndCov",
                                     "Annual_NLCD_LndCov_2024_CU_C1V1.tif")))
    ap.add_argument("--out", default=OUT_DIR)
    args = ap.parse_args()
    sys.path.insert(0, args.src)
    from hurricanevuln import product, windfield as W
    from hurricanevuln.fragility import prepare

    bundle = json.load(open(os.path.join(args.src, "web", "bundle.json"), encoding="utf-8"))
    m_any, m_des = load_models(bundle)

    # 1. parity with the published portal
    cases = pd.DataFrame([c["x"] for c in bundle["frag_cases"]])
    pa, pdes = predict(m_any, m_des, cases, group_known=False)
    err = max(np.abs(pa - [c["p_any"] for c in bundle["frag_cases"]]).max(),
              np.abs(pdes - [c["p_des"] for c in bundle["frag_cases"]]).max())
    assert err < 1e-9, f"model parity failed: {err}"
    print(f"model parity: {len(cases)} cases, max abs difference {err:.1e}")

    fr = pd.read_csv(os.path.join(args.src, "data", "processed", "fragility.csv"), dtype={"county_fips": str})
    d = product.apply(prepare(fr), bundle["spec"])
    n = len(d)
    lat_r, lon_r = np.radians(d.lat.to_numpy()), np.radians(d.lon.to_numpy())
    value = d.val_struct.to_numpy(float)

    # 2. wind, step by step
    storms = W.parse_hurdat2(os.path.join(args.src, "data", "raw", "hurdat2_atlantic.txt"))
    track = W.find(storms, "Michael", 2018)["track"]
    P = step_parameters(track)
    landfall = pd.Timestamp(LANDFALL_UTC)
    assert (track.time == landfall).any(), "the best track has no record at the landfall time"
    t_h = (P["time"] - landfall).dt.total_seconds().to_numpy() / 3600.0
    i_land = int(np.argmin(np.abs(t_h)))
    assert abs(t_h[i_land]) < 1e-9

    series_idx = np.flatnonzero((t_h >= SERIES_H[0] - 1e-9) & (t_h <= SERIES_H[1] + 1e-9))
    series = {k: [] for k in ("n_hurr", "exp_damaged", "exp_destroyed", "new_damaged", "new_destroyed", "value_hurr_musd")}
    peak = np.zeros(n)
    t_peak = np.full(n, np.nan)
    want = set(series_idx.tolist())
    for i in range(len(t_h)):
        v, _ = wind_at(P, i, lat_r, lon_r)
        up = v > peak
        peak[up] = v[up]
        t_peak[up] = t_h[i]
        if i in want:
            dd = d.assign(wind_ms=peak)
            ka, kd = predict(m_any, m_des, dd, group_known=True)
            na, nd = predict(m_any, m_des, dd, group_known=False)
            hur = peak >= HURRICANE_MS
            series["n_hurr"].append(int(hur.sum()))
            series["exp_damaged"].append(round(float(ka.sum()), 1))
            series["exp_destroyed"].append(round(float(kd.sum()), 1))
            series["new_damaged"].append(round(float(na.sum()), 1))
            series["new_destroyed"].append(round(float(nd.sum()), 1))
            series["value_hurr_musd"].append(round(float(value[hur].sum()) / 1e6, 1))
    err = float(np.abs(peak - fr.wind_ms.to_numpy()).max())
    assert err < 1e-6, f"peak wind differs from fragility.csv: {err}"
    print(f"wind parity: running peak equals fragility.csv wind_ms for all {n:,} buildings (max abs difference {err:.1e})")
    for k, s in series.items():
        assert all(b >= a - 1e-9 for a, b in zip(s, s[1:])), f"series {k} decreases"

    # 3. final state
    dd = d.assign(wind_ms=peak)
    ka, kd = predict(m_any, m_des, dd, group_known=True)
    na, nd = predict(m_any, m_des, dd, group_known=False)
    obs_any, obs_des = d["any"].to_numpy(), d["des"].to_numpy()
    totals = {"n": n, "exp_any": round(float(ka.sum()), 1), "exp_des": round(float(kd.sum()), 1),
              "exp_any_new": round(float(na.sum()), 1), "exp_des_new": round(float(nd.sum()), 1),
              "obs_any": int(obs_any.sum()), "obs_des": int(obs_des.sum()),
              "n_hurr": int((peak >= HURRICANE_MS).sum()), "value_musd": round(float(value.sum()) / 1e6, 1)}
    print("totals:", totals)

    # 4. cells
    g = pd.DataFrame({"cx": np.floor(d.lon.to_numpy() / CELL).astype(int), "cy": np.floor(d.lat.to_numpy() / CELL).astype(int),
                      "ka": ka, "kd": kd, "na": na, "nd": nd, "oa": obs_any, "od": obs_des, "v": peak, "t": t_peak,
                      "val": value})
    c = g.groupby(["cx", "cy"]).agg(n=("ka", "size"), ka=("ka", "sum"), kd=("kd", "sum"), na=("na", "sum"),
                                    nd=("nd", "sum"), oa=("oa", "sum"), od=("od", "sum"), v=("v", "mean"),
                                    t=("t", "median"), val=("val", "sum")).reset_index()
    c = c[c.n >= MIN_N]
    rows = [[round((r.cx + 0.5) * CELL, 3), round((r.cy + 0.5) * CELL, 3), int(r.n), round(r.ka, 2), round(r.kd, 3),
             int(r.oa), int(r.od), round(r.v, 1), round(r.t, 2), round(r.val / 1e6, 2), round(r.na, 2), round(r.nd, 3)]
            for r in c.itertuples()]
    totals["cells"] = {"count": len(rows), "buildings": int(c.n.sum()), "share_of_buildings": round(float(c.n.sum()) / n, 4)}
    print(f"cells: {len(rows):,} with >= {MIN_N} buildings, covering {c.n.sum():,} of {n:,} buildings")

    # 5. track steps and wind parity points
    ti = np.flatnonzero((t_h >= TRACK_H[0] - 1e-9) & (t_h <= TRACK_H[1] + 1e-9))
    trk = [{"t_h": round(float(t_h[i]), 2), "lat": round(float(P["lat"][i]), 5), "lon": round(float(P["lon"][i]), 5),
            "vmax_ms": round(float(P["vmax"][i]), 4), "rmw_km": round(float(P["rm"][i]), 4), "b": round(float(P["b"][i]), 6),
            "vt_ms": round(float(P["vt"][i]), 5), "heading_deg": round(float(np.degrees(P["head"][i])) % 360, 4)}
           for i in ti]
    rng = np.random.default_rng(20181010)
    parity = []
    for _ in range(20):
        i = int(rng.choice(np.flatnonzero((t_h >= -10) & (t_h <= 8))))
        la, lo = float(rng.uniform(29.3, 31.4)), float(rng.uniform(-86.6, -83.6))
        v, phi = wind_at(P, i, np.radians(la), np.radians(lo))
        parity.append({"lat": round(la, 4), "lon": round(lo, 4), "t_h": round(float(t_h[i]), 2),
                       "wind_ms": round(float(v), 4),
                       "dir_deg": round(float((np.degrees(phi) - 90.0 - INFLOW_DEG) % 360.0), 2)})

    wind = {
        "about": ("Sustained 1-minute wind at 10 m in open terrain (the best-track reference). At a track step: "
                  "dy = (lat - clat) * R, dx = (lon - clon) * R * cos(clat) with angles in radians; r = max(hypot(dx, dy), r_min_km); "
                  "phi = atan2(dx, dy) is the bearing of the site from the centre; x = (rmw_km / r) ^ b; "
                  "wind = (vsym + asym * vt_ms * cos(phi - heading - 90 deg)) * sqrt(x * exp(1 - x)), "
                  "vsym = max(vmax_ms - asym * vt_ms, 0). The track steps carry every per-step quantity "
                  "(15-minute steps of the linearly interpolated NOAA best track; heading is the bearing of the motion, "
                  "clockwise from north; rmw_km is Willoughby et al. 2006 where the best track has no radius; "
                  "b is Vickery and Wadhera 2008, clipped to 0.8-2.2). The peak wind of a site is the maximum over steps. "
                  "The product defines speed only. dir_deg is a display convention: the bearing the air moves towards, "
                  "counter-clockwise flow turned inwards by inflow_deg, dir = phi - 90 - inflow_deg."),
        "params": {"R_km": P["R"], "r_min_km": 0.5, "asym": 0.5, "step_min": 15, "kt_ms": W.KT,
                   "hurricane_force_ms": round(HURRICANE_MS, 3), "inflow_deg": INFLOW_DEG,
                   "rmw_willoughby": "46.4 * exp(-0.0155 * vmax_ms + 0.0169 * |lat|) km",
                   "b_vickery": "clip(1.881 - 0.00557 * rmw_km - 0.01097 * |lat|, 0.8, 2.2)"},
        "parity": parity,
    }

    si = series_idx
    out = {
        "event": "Hurricane Michael", "date": "2018-10-10", "landfall": "Mexico Beach, Florida",
        "landfall_utc": "2018-10-10T17:30Z",
        "bbox": list(BBOX),
        "projection": "equirectangular (x linear in longitude, y linear in latitude); the frame is 16:10 at its mid-latitude",
        "track": trk,
        "wind": wind,
        "cells": {"deg": CELL, "min_buildings": MIN_N,
                  "fields": ["lon", "lat", "n", "exp_any", "exp_des", "obs_any", "obs_des", "v_peak_ms", "t_peak_h",
                             "value_musd", "exp_any_new", "exp_des_new"],
                  "rows": rows},
        "series": {"t_h": [round(float(t_h[i]), 2) for i in si],
                   "vmax_ms": [round(float(P["vmax"][i]), 1) for i in si], **series},
        "coast": coast(states_zip(args.states), args.nlcd),
        "places": [{"name": p[0], "lat": p[1], "lon": p[2]} for p in PLACES],
        "totals": totals,
        "definitions": {
            "exp_any / exp_des / exp_damaged / exp_destroyed": "sums of model probabilities with the fitted effect of each building's county (replay of the calibration storm)",
            "exp_any_new / exp_des_new / new_damaged / new_destroyed": "the same with the county effect unknown and integrated out, as the public portal computes for a new storm",
            "obs_any": "buildings with a FEMA remote-sensing damage record (Affected, Minor, Major or Destroyed)",
            "obs_des": "buildings recorded as Major or Destroyed; this is the model's 'destroyed' class",
            "n_hurr / value_hurr_musd": "buildings whose peak wind so far reached 64 kt, and their structure value (USACE NSI), million USD",
            "v_peak_ms / t_peak_h": "cell mean of the buildings' peak wind, and the median hour (relative to landfall) at which it occurred",
        },
        "notes": ("The fragility model was fitted to this storm: 130,744 buildings in Hurricane Michael's FEMA-assessed footprint "
                  "(Florida Panhandle and south-west Georgia). With each county's fitted assessment effect the expected counts "
                  "reproduce the recorded ones (in-sample). For a county the model has not seen, the portal integrates over the "
                  "between-county spread, which is wide for the destroyed class, so exp_des_new is far above the recorded count."),
    }
    os.makedirs(args.out, exist_ok=True)
    path = os.path.join(args.out, "hurricane.json")
    json.dump(out, open(path, "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)
    print("wrote", path, f"{os.path.getsize(path) / 1e3:.0f} KB")

    # 6. response curves for one archetype (portal computation)
    x = np.arange(30, 76, 1.0)
    base = {"construction": "wood", "use": "single_family", "storeys": "1", "era": "1970_1993", "quality": "average",
            "foundation": "slab", "log_area": float(np.log(1800.0)), "low_ground": 0.0, "coastal_v": 0.0}
    curves = {"x_ms": x.tolist(), "fitted_range_ms": [round(float(fr.wind_ms.min()), 1), round(float(fr.wind_ms.max()), 1)]}
    for key, era, label in (("typical", "1970_1993", "Wood-frame single-family home, one storey, slab foundation, 1,800 sq ft, "
                             "built before 2010, outside the coastal V zone"),
                            ("code2010", "2010_2018", "The same home built 2010-2018 (Florida Building Code)")):
        frame = pd.DataFrame([{**base, "era": era, "wind_ms": float(v)} for v in x])
        frame = product.apply(frame, bundle["spec"])
        pa, pdes = predict(m_any, m_des, frame, group_known=False)
        curves[key] = {"label": label, "p_any": [round(float(v), 4) for v in pa], "p_des": [round(float(v), 4) for v in pdes]}
    curves["about"] = ("P(any visible damage) and P(destroyed) at a sustained wind, for a building in a storm and county the "
                       "model has not seen (county effect integrated out), as the public portal computes. Winds outside "
                       "fitted_range_ms are extrapolated.")
    cpath = os.path.join(args.out, "curves.json")
    allc = json.load(open(cpath, encoding="utf-8")) if os.path.exists(cpath) else {}
    allc["hurricane"] = curves
    json.dump(allc, open(cpath, "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)
    print("wrote", cpath, f"{os.path.getsize(cpath) / 1e3:.1f} KB")


if __name__ == "__main__":
    main()
