"""Wildfire tab of the home-page hero: the 2018 Camp Fire (Paradise, California) with the WildfireVuln model.

Writes public/data/hero/wildfire.json, public/media/hero/camp-hillshade.webp and the "wildfire" block of
public/data/hero/curves.json. Only aggregates are written: 250 m cells with at least 5 inspected structures and
totals. No structure records and no model coefficients leave this script.

Inputs (read-only)
  --src        WildfireVuln project folder (env WILDFIREVULN_DIR). Used: the `wildfirevuln` package,
               web/bundle.json (fitted `model` with the per-fire effects, product `spec`, `parity` cases, spacing
               `presets`) and data/processed/dins_structures.csv (CAL FIRE DINS inspections, 83,900 structures).
  --dem        folder with USGS 3DEP 1 arc-second tiles USGS_1_nYYwXXX.tif (env ECI_DEM_DIR).
  --perimeter  GeoJSON of the fire perimeter (env ECI_CAMP_PERIMETER). When missing it is fetched once from the
               public NIFC InterAgencyFirePerimeterHistory service into the system temp folder; if that fails the
               perimeter is left out.

Method
  1. Model. The package's own classes (wildfirevuln.model.Design / VulnModel) are filled with the coefficients of
     web/bundle.json, so probabilities are the portal's. The 40 parity cases of the bundle must reproduce.
  2. Base case. P(destroyed) = logistic(eta + u_Camp) for every inspected structure of the Camp Fire: eta from the
     graded features as inspected (unknown fields take the training frequencies of their known levels, as in the
     published model), u_Camp the fire's own fitted severity effect, as the portal does when it replays a past
     fire. Commercial structures use the model's commercial feature effects.
  3. Hardened case. The same structures with the evidence-supported mitigation credits: built 2008 or later
     (Chapter 7A), enclosed eaves, vent mesh of 1/8 inch or finer, no wood roof. Rules: a structure recorded with
     no eaves keeps the reference level (nothing to enclose), a structure recorded with no vents keeps that level,
     and each credit is applied only where it lowers the structure's linear predictor, so no structure gets worse.
     Structure type and spacing are unchanged.
  4. Cells. The grid of the public portal: ix = floor(lon * kx / 250), iy = floor(lat * 110540 / 250) with
     kx = 111320 * cos(mean latitude of the fire's structures). Cells are rectangles in longitude / latitude, so
     they sit exactly on the hillshade. Cells with fewer than 5 structures are dropped (their structures still
     count in the totals).
  5. Hillshade. 3DEP elevation resampled to the frame (about 30 m per pixel), lit from several directions and
     toned to dark slate for a dark page.
  6. Curves. One archetype home across the fire severity percentile: P = logistic(eta + tau * z_q), tau the fitted
     between-fire spread, as the portal's "mild" and "severe" fire scenarios.

Run:  python tools/build_hero_wildfire.py     (numpy, pandas, scipy, rasterio, shapely, pillow)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import urllib.parse
import urllib.request

import numpy as np
import pandas as pd
from scipy.special import expit
from scipy.stats import norm

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
EVENT = "Camp 2018"
CELL_M = 250.0
MIN_N = 5
KY = 110540.0                              # metres per degree of latitude (portal grid)
CENTER = (-121.608, 39.750)                # frame centre (lon, lat)
DLAT = 0.270                               # frame height in degrees; the width follows from 16:10
IMG = (1600, 1000)
PERIMETER_URL = ("https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/"
                 "InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0/query?")
PERIMETER_QUERY = {"where": "INCIDENT='CAMP' AND FIRE_YEAR_INT=2018 AND SOURCE='CALFIRE'",
                   "outFields": "OBJECTID,INCIDENT,FIRE_YEAR_INT,GIS_ACRES,SOURCE,DATE_CUR",
                   "outSR": "4326", "geometryPrecision": "5", "f": "geojson"}


def frame():
    """w, s, e, n of a 16:10 frame (true shape at its mid-latitude) and its metres per degree of longitude."""
    kx = 111320.0 * np.cos(np.radians(CENTER[1]))
    dlon = 1.6 * DLAT * KY / kx
    return (round(CENTER[0] - dlon / 2, 5), round(CENTER[1] - DLAT / 2, 5),
            round(CENTER[0] + dlon / 2, 5), round(CENTER[1] + DLAT / 2, 5)), kx


def load_model(bundle):
    """The package's VulnModel carrying the published coefficients."""
    from wildfirevuln.model import Design, VulnModel
    mj = bundle["model"]
    dj = mj["design"]
    dz = Design(cats=dj["cats"], use_num=bool(dj["num"]), interact=bool(dj["interact"]))
    dz.levels, dz.freq, dz.mean, dz.sd, dz.columns = dj["levels"], dj["freq"], dj["mean"], dj["sd"], dj["columns"]
    dz.feat_idx = list(dj["feat_idx"])
    dz.base = dz.columns[:len(dz.columns) - len(dz.feat_idx)]
    m = VulnModel(dz)
    m.mu, m.beta, m.tau2, m.events = float(mj["mu"]), np.asarray(mj["beta"], float), float(mj["tau2"]), dict(mj["events"])
    return m


def harden(model, raw, graded):
    """Linear predictor with every supported credit applied where it helps; returns (eta_hardened, counts)."""
    eta0 = model.linpred(graded)
    changes = {
        "era": graded.era.where(graded.era == "post2008", "post2008"),
        "eaves": graded.eaves.where((raw.eaves == "none").to_numpy(), "enclosed"),     # no eaves: nothing to enclose
        "vents": graded.vents.where((raw.vents == "none").to_numpy(), "fine"),         # no vents: keeps its level
        "roof": pd.Series("asphalt", index=graded.index),                              # reference: any non-wood roof
    }
    eta, applied = eta0.copy(), {}
    for field, new in changes.items():
        delta = model.linpred(graded.assign(**{field: new.to_numpy()})) - eta0
        applied[field] = int((delta < -1e-12).sum())
        eta += np.minimum(delta, 0.0)
    return eta, applied


def hillshade(dem_dir, bbox, kx, path):
    import rasterio
    from PIL import Image
    from rasterio.enums import Resampling
    from rasterio.merge import merge

    w, s, e, n = bbox
    tiles = []
    for la in range(int(np.floor(s)) + 1, int(np.floor(n)) + 2):
        for lo in range(int(np.ceil(-w)), int(np.ceil(-e)) - 1, -1):
            f = os.path.join(dem_dir, f"USGS_1_n{la:02d}w{lo:03d}.tif")
            if os.path.exists(f):
                tiles.append(f)
    assert tiles, f"no 3DEP tile for the frame in {dem_dir}"
    srcs = [rasterio.open(f) for f in tiles]
    W, H = IMG
    z, _ = merge(srcs, bounds=(w, s, e, n), res=((e - w) / W, (n - s) / H), resampling=Resampling.bilinear)
    for sr in srcs:
        sr.close()
    z = z[0, :H, :W].astype("float64")
    dx, dy = (e - w) * kx / W, (n - s) * KY / H
    gy, gx = np.gradient(z)
    gx, gy = gx / dx, -gy / dy                        # east and north slopes (rows run south)
    zf = 1.6                                          # vertical exaggeration for legibility
    norm_ = np.sqrt((zf * gx) ** 2 + (zf * gy) ** 2 + 1.0)
    nx, ny, nz = -zf * gx / norm_, -zf * gy / norm_, 1.0 / norm_
    shade = np.zeros_like(z)
    for az, wt in ((315, 0.55), (270, 0.15), (0, 0.15), (225, 0.15)):
        a, alt = np.radians(az), np.radians(45.0)
        shade += wt * np.clip(nx * np.sin(a) * np.cos(alt) + ny * np.cos(a) * np.cos(alt) + nz * np.sin(alt), 0, 1)
    tone = np.clip(0.5 + 1.35 * (shade - np.sin(np.radians(45.0))), 0, 1) ** 0.9
    rel = (z - np.percentile(z, 2)) / max(np.percentile(z, 98) - np.percentile(z, 2), 1.0)
    tone = np.clip(tone * (0.86 + 0.22 * np.clip(rel, 0, 1)), 0, 1)       # ridges slightly lighter than valleys
    lo, hi = np.array([5.0, 8.0, 14.0]), np.array([62.0, 74.0, 94.0])    # deep slate to lit slate
    rgb = (lo[None, None, :] + tone[:, :, None] * (hi - lo)[None, None, :]).round().astype("uint8")
    img = Image.fromarray(rgb)
    for q in (92, 88, 84, 80, 76, 72, 66, 60):
        img.save(path, "WEBP", quality=q, method=6)
        if os.path.getsize(path) <= 350_000:
            break
    print(f"hillshade: {W}x{H}, {dx:.1f} m per pixel, elevation {z.min():.0f}-{z.max():.0f} m, "
          f"quality {q}, {os.path.getsize(path) / 1e3:.0f} KB")
    return {"file": "media/hero/camp-hillshade.webp", "bbox": list(bbox), "width": W, "height": H,
            "source": "USGS 3DEP 1 arc-second elevation"}


def perimeter(path):
    """Simplified rings of the official perimeter, or None."""
    from shapely.geometry import shape
    try:
        if not (path and os.path.exists(path)):
            cache = os.path.join(tempfile.gettempdir(), "eci_tools_cache")
            os.makedirs(cache, exist_ok=True)
            path = os.path.join(cache, "camp_perimeter_nifc.geojson")
            if not os.path.exists(path):
                url = PERIMETER_URL + urllib.parse.urlencode(PERIMETER_QUERY)
                print("fetching the fire perimeter from the NIFC service")
                urllib.request.urlretrieve(url, path)
        gj = json.load(open(path, encoding="utf-8"))
        feats = [f for f in gj["features"] if str(f["properties"].get("SOURCE", "")).upper() == "CALFIRE"] or gj["features"]
        f = max(feats, key=lambda x: x["properties"].get("GIS_ACRES") or 0)
        g = shape(f["geometry"]).simplify(0.0006, preserve_topology=True)
        rings = []
        for p in getattr(g, "geoms", [g]):
            if p.area < 3e-6:                      # slivers under about 3 ha
                continue
            rings.append([[round(x, 4), round(y, 4)] for x, y in p.exterior.coords])
        pr = f["properties"]
        info = {"source": "NIFC InterAgencyFirePerimeterHistory (record from CAL FIRE)", "incident": pr.get("INCIDENT"),
                "gis_acres": round(float(pr.get("GIS_ACRES")), 0), "date_current": pr.get("DATE_CUR"),
                "simplify_deg": 0.0006, "holes": "dropped"}
        print(f"perimeter: {len(rings)} rings, {sum(len(r) for r in rings)} points, {pr.get('GIS_ACRES'):,.0f} acres")
        return rings, info
    except Exception as exc:                        # optional layer: never fail the build for it
        print("perimeter left out:", exc)
        return None, None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", default=os.environ.get("WILDFIREVULN_DIR", os.path.join("..", "wildfirevuln")))
    ap.add_argument("--dem", default=os.environ.get(
        "ECI_DEM_DIR", os.path.join("..", "flood-risk-atlas", "data", "raw", "dem3dep_1as")))
    ap.add_argument("--perimeter", default=os.environ.get("ECI_CAMP_PERIMETER", ""))
    ap.add_argument("--out", default=os.path.join(PROJECT, "public"))
    args = ap.parse_args()
    sys.path.insert(0, args.src)
    from wildfirevuln import product

    bundle = json.load(open(os.path.join(args.src, "web", "bundle.json"), encoding="utf-8"))
    spec = bundle["spec"]
    model = load_model(bundle)
    tau = float(np.sqrt(model.tau2))

    # 1. parity with the published portal
    cases = product.apply(pd.DataFrame([c["home"] for c in bundle["parity"]]), spec)
    err = max(np.abs(model.predict(cases) - [c["p_prior"] for c in bundle["parity"]]).max(),
              np.abs(model.linpred(cases) - [c["eta"] for c in bundle["parity"]]).max())
    assert err < 1e-7, f"model parity failed: {err}"
    print(f"model parity: {len(cases)} cases, max abs difference {err:.1e} (bundle values are rounded to 8 decimals)")

    # 2-3. base and hardened probabilities for the Camp Fire
    d = pd.read_csv(os.path.join(args.src, "data", "processed", "dins_structures.csv"), low_memory=False)
    raw = d[d.event == EVENT].reset_index(drop=True)
    graded = product.apply(raw, spec)
    u = model.events[EVENT]
    p_base = expit(model.linpred(graded) + u)
    eta_h, applied = harden(model, raw, graded)
    p_hard = expit(eta_h + u)
    assert (p_hard <= p_base + 1e-12).all()
    res = (raw.asset == "residential").to_numpy()

    def tot(mask):
        return {"n": int(mask.sum()), "obs_destroyed": int(raw.burnt.to_numpy()[mask].sum()),
                "exp_base": round(float(p_base[mask].sum()), 1), "exp_hardened": round(float(p_hard[mask].sum()), 1)}
    totals = tot(np.ones(len(raw), bool))
    totals["residential"] = tot(res)
    totals["commercial"] = tot(~res)
    totals["damage_bands"] = {str(int(k)): int(v) for k, v in raw.damage.value_counts().sort_index().items()}
    print("totals:", totals)
    print("credits applied to structures:", applied, "| Camp effect u =", round(u, 3), "| tau =", round(tau, 3))

    # 4. cells on the portal's grid
    bbox, _ = frame()
    lat0 = float(raw.lat.mean())
    kx = 111320.0 * np.cos(np.radians(lat0))
    ix = np.floor(raw.lon.to_numpy() * kx / CELL_M).astype(int)
    iy = np.floor(raw.lat.to_numpy() * KY / CELL_M).astype(int)
    ix0, iy0 = int(np.floor(bbox[0] * kx / CELL_M)), int(np.floor(bbox[1] * KY / CELL_M))
    cols = int(np.floor(bbox[2] * kx / CELL_M)) - ix0 + 1
    rows_n = int(np.floor(bbox[3] * KY / CELL_M)) - iy0 + 1
    g = pd.DataFrame({"ix": ix, "iy": iy, "b": raw.burnt.to_numpy(), "pb": p_base, "ph": p_hard})
    c = g.groupby(["ix", "iy"]).agg(n=("b", "size"), b=("b", "sum"), pb=("pb", "sum"), ph=("ph", "sum")).reset_index()
    c = c[c.n >= MIN_N]
    assert ((c.ix >= ix0) & (c.ix < ix0 + cols) & (c.iy >= iy0) & (c.iy < iy0 + rows_n)).all(), "cells outside the frame"
    cells = [[int(r.ix - ix0), int(r.iy - iy0), round((r.ix + 0.5) * CELL_M / kx, 5), round((r.iy + 0.5) * CELL_M / KY, 5),
              int(r.n), int(r.b), round(r.pb, 2), round(r.ph, 2)] for r in c.itertuples()]
    totals["cells"] = {"count": len(cells), "structures": int(c.n.sum()),
                       "suppressed_structures": int(len(raw) - c.n.sum())}
    pub = next((x for x in bundle["cells"] if x["event"] == EVENT), None)      # same cells as the public portal
    if pub:
        mine = {(round(r[2], 5), round(r[3], 5)): (r[4], r[5]) for r in cells}
        theirs = {(round(x[0], 5), round(x[1], 5)): (x[2], x[3]) for x in pub["cells"]}
        assert mine == theirs, "cells differ from the portal's published cells"
        print(f"cells: {len(cells)} with >= {MIN_N} structures, identical to the portal's published Camp cells")

    # 5. terrain and perimeter
    media = os.path.join(args.out, "media", "hero")
    os.makedirs(media, exist_ok=True)
    shade = hillshade(args.dem, bbox, 111320.0 * np.cos(np.radians(CENTER[1])), os.path.join(media, "camp-hillshade.webp"))
    rings, pinfo = perimeter(args.perimeter)

    out = {
        "event": "Camp Fire", "date": "2018-11-08", "place": "Paradise, California",
        "bbox": list(bbox),
        "projection": "equirectangular (x linear in longitude, y linear in latitude); the frame is 16:10 at its mid-latitude",
        "grid": {"cell_m": CELL_M, "crs": "local equirectangular grid of the public portal (not an EPSG code)",
                 "lat0": round(lat0, 6), "m_per_deg_lon": round(kx, 3), "m_per_deg_lat": KY,
                 "ix0": ix0, "iy0": iy0, "x0": round(ix0 * CELL_M / kx, 6), "y0": round(iy0 * CELL_M / KY, 6),
                 "cell_deg_lon": round(CELL_M / kx, 8), "cell_deg_lat": round(CELL_M / KY, 8),
                 "cols": cols, "rows": rows_n,
                 "about": ("Cell (col, row) covers longitude x0 + col * cell_deg_lon to x0 + (col + 1) * cell_deg_lon and "
                           "latitude y0 + row * cell_deg_lat to y0 + (row + 1) * cell_deg_lat; row 0 is the southernmost. "
                           "lon, lat in each row are the cell centre. Cells are rectangles in longitude / latitude, so "
                           "they map onto the hillshade with the same linear transform as the frame.")},
        "cells": {"min_structures": MIN_N,
                  "fields": ["col", "row", "lon", "lat", "n", "obs_destroyed", "exp_base", "exp_hardened"], "rows": cells},
        "totals": totals,
        "hardening": ("Every structure gets the mitigation credits the inspection record supports: built 2008 or later "
                      "(Chapter 7A), enclosed eaves, vent mesh of 1/8 inch or finer, and no wood roof. A structure recorded "
                      "with no eaves or no vents keeps that level, and a credit is applied only where it lowers the "
                      "structure's modelled probability. Structure type and neighbourhood spacing are unchanged. Other "
                      "features (siding, windows, decks, fences, metal or tile roofs) earn nothing because the post-fire "
                      "record does not support them. Structures whose probability each credit lowers (unknown fields included): "
                      + ", ".join(f"{k} {v:,}" for k, v in applied.items()) + "."),
        "hillshade": shade,
        "definitions": {
            "n": "inspected structures (CAL FIRE DINS): homes, commercial buildings and infrastructure",
            "obs_destroyed": "structures recorded as Destroyed (>50%)",
            "exp_base": "sum of model P(destroyed) with the Camp Fire's own fitted severity effect and the features as inspected",
            "exp_hardened": "the same sum with the supported mitigation credits applied",
        },
        "notes": ("WildfireVuln gives the probability that a structure is destroyed once fire reaches its neighbourhood. "
                  "Here the fire's own severity effect, fitted to this fire's inspections, is used, so the base case "
                  "reproduces the recorded total closely (in-sample). Hardening changes the building, not the fire."),
    }
    if rings:
        out["perimeter"] = rings
        out["perimeter_info"] = pinfo
    os.makedirs(os.path.join(args.out, "data", "hero"), exist_ok=True)
    path = os.path.join(args.out, "data", "hero", "wildfire.json")
    json.dump(out, open(path, "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)
    print("wrote", path, f"{os.path.getsize(path) / 1e3:.0f} KB")

    # 6. response curves for one archetype across the fire severity percentile
    sub = next(p for p in bundle["presets"]["residential"] if p["name"] == "Suburban")
    home = {"struct": "sfr_1", "era": "pre1990", "roof": "asphalt", "eaves": "open", "vents": "coarse",
            "n30": sub["n30"], "n100": sub["n100"], "nn_m": sub["nn_m"]}
    hard = {**home, "era": "post2008", "eaves": "enclosed", "vents": "fine"}
    pct = np.arange(5, 100, 5)
    z = norm.ppf(pct / 100.0)
    curves = {"x_pct": pct.tolist()}
    for key, h, label in (("typical", home, "Single-family home, one storey, built before 1990, asphalt roof, open eaves, "
                           "vent mesh coarser than 1/8 inch, suburban spacing"),
                          ("hardened", hard, "The same home built 2008 or later (Chapter 7A) with enclosed eaves and "
                           "vent mesh of 1/8 inch or finer")):
        eta = float(model.linpred(product.apply(pd.DataFrame([h]), spec))[0])
        curves[key] = {"label": label, "p": [round(float(v), 4) for v in expit(eta + tau * z)],
                       "p_new_fire": round(float(model.predict(product.apply(pd.DataFrame([h]), spec))[0]), 4)}
    curves["about"] = ("P(destroyed | fire reaches the neighbourhood) across the fire severity percentile: the fitted "
                       "between-fire spread, P = logistic(eta + tau * z). p_new_fire integrates over that spread "
                       "(a fire of unknown severity), as the public portal does.")
    cpath = os.path.join(args.out, "data", "hero", "curves.json")
    allc = json.load(open(cpath, encoding="utf-8")) if os.path.exists(cpath) else {}
    allc["wildfire"] = curves
    json.dump(allc, open(cpath, "w", encoding="utf-8"), separators=(",", ":"), allow_nan=False)
    print("wrote", cpath, f"{os.path.getsize(cpath) / 1e3:.1f} KB")


if __name__ == "__main__":
    main()
