"""StormTwin surge data: Mexico Beach, Florida, as it stood before Hurricane Michael (10 October 2018), for the
storm-surge module of StormTwin in public/stormtwin/surge/. The module is the FloodTwin app run on this dataset.

Writes into public/stormtwin/surge/data/:
  meta.json         grid (NAD83 / UTM 16N, 5,280 by 4,400 m), coordinate fits, labels, the dune line, sources
  dem_2m.bin.gz     ground elevation at 2 m, m NAVD88 (uint16, zigzag row deltas, z = v * 0.01 - 30)
  land_2m.bin.gz    land cover at 2 m: 0 paved or built-up ground, 1 sea (the boundary), 2 grass and scrub,
                    3 tree canopy, 4 bare sand
  bldg_2m.bin.gz    building cover per 2 m cell;  fema_2m.bin.gz: FEMA effective flood zone per 2 m cell
  buildings.json    building outlines, heights and inventory attributes;  trees.json: trees;  cars.json: empty
  ortho_1m.webp     the 2017 imagery;  ao_2m.webp: ground shading
  events.json       the boundary water level of Hurricane Michael, the surveyed marks, design rainfall, sea level
                    rise, FEMA base flood elevations, damage tables
  validation.json   the model against the surveyed marks and the reported damage; the figures of the replay and
                    of the defence cases

Every layer is of 2017, because the storm destroyed much of the town:
  ground      USGS 3DEP 1 m bare earth, project FL_Lower_Choctawhatchee_2017 (flown May 2017). The 3DEP service
              shows the lidar flown after the storm by default; the request is locked to the rasters of 2017.
  buildings   outlines and heights from the lidar points of the same project (the public point archive on AWS):
              roof returns 2.2 m or more above the ground, single-return, not vegetated in the 2017 imagery,
              in patches of 40 m2 or more.
  imagery     USDA NAIP, 1 m, four bands, flown 24 October and 10 November 2017 (Planetary Computer archive).
  values      USACE National Structure Inventory. It is the current inventory, matched to the 2017 outlines by
              position: an outline without an inventory point within 15 m carries no value.

The boundary water level (events.json, gauge)
  The record of the USGS storm-tide sensor on the Mexico Beach pier (STN site FLBAY03283, ft NAVD88) is published
  as a plot: figure 6 of the National Hurricane Center report on the storm. The sensor step traces the
  wave-filtered ("storm tide") curve from that image. The axes are placed from the plot's own grid lines, and the
  peak is pinned to the value the report gives in its text and in table 3 (15.55 ft) at the time printed on the
  plot (17:39 UTC). The sensor sat at 7.0 ft, so the record exists only while the water was above that, and once
  the water has fallen back to the sensor the plotted curve runs along that floor. The record is therefore used
  until it first comes within 0.3 ft of the floor (about 19:06 UTC); from there the series falls over one hour to
  NOAA 8729108 Panama City and then follows that gauge. Before the record it follows NOAA 8728690 Apalachicola,
  joined over 15 minutes. One value a minute from 12:00 UTC on 10 October to 00:00 UTC on 11 October.

The wave allowance (0.72 m, the constant WAVE_ALLOWANCE in the app's js/scenarios.js)
  The filtered record leaves out the waves; marks surveyed near the shore include them. The allowance is the mean
  of the USGS high-water marks that the hurricane report lists for Mexico Beach (table 3) less the sensor's peak.
  Those marks are printed with positions to 0.01 degree, so they cannot be placed on the grid. Sites that also
  appear among the marks with positions are left out of the mean. The default replay does not use the allowance;
  the event "Michael with wave allowance" does. The validation step stops if the app's constant differs from it.

Validation (validation.json)
  Every surveyed mark with a published position inside the model: the USGS marks of Open-File Report 2019-1059,
  table 2, and the marks measured by Kennedy and others (2020), table 1. None is used to build the model or the
  allowance. The runs step runs the app in headless Chrome (tools/qa_stormtwin_surge.mjs --write) with the sensor
  record alone, with the allowance, and with the defence cases. The validation step compares the peak water
  surface at each mark, sorts the marks by what they record (inside a building, an outside wall or an eyewitness,
  the edge of the flood, a USGS mark of unstated kind) and writes bias, mean absolute error and RMSE for each
  group and each run, next to the damage counts of the hurricane report. Nothing is typed in: the marks, the peak
  values and the counts are read from the three documents by the reports step, which stops if a table does not
  read as expected.

The model solves still water. Waves, wind and the erosion of the dunes are not in it; Model notes in the app says so.
Only evaluated damage tables leave this script (damage ratio against depth for each building type, Florida
calibration), as in FloodTwin: no model coefficients. No address, owner or parcel id.

Steps, in the order they run by default (name steps to run only those):
  dem lidar ortho vectors   downloads into the work folder; a file already there is kept unless --fresh
  reports                   the marks, the sensor's peak and the damage counts, read from the three reports
  sensor                    the sensor record, traced from the report's figure
  surface terrain city      the lidar surface; ground, land cover, flood zones, imagery; buildings, trees, shading
  events meta               events.json, meta.json
  publish                   copies the files into the app
  runs                      node tools/qa_stormtwin_surge.mjs --write <work>/runs (Chrome on a GPU, playwright-core);
                            it runs the app in public/stormtwin/surge with the data published there
  validation                validation.json from the runs; then publish runs again

Inputs (environment variables):
  STORMTWIN_SURGE_WORK   work folder for downloads and intermediate files (default tools/.capture/stormtwin_surge;
                         about 2 GB, not for the repository)
  STORMTWIN_SURGE_OUT    where publish copies the files (default public/stormtwin/surge/data)
  ECI_FLOODTWIN          the FloodTwin web folder (default ../floodtwin/web, a checkout next to this project); the
                         damage model is read from data/raw/floodvuln_model.json next to that folder
  FLOODVULN_MODEL        the damage model file itself, if it is somewhere else
  ST_LIDAR_DEPTH         depth of the lidar point archive to read (default 15, about 8 points per m2 on land)
  ST_DUNE_SETBACK        distance of the dune line behind the water's edge in metres (default 55)
  CAPTURE_MODULES, CHROME_PATH   read by the QA tool: where playwright-core and Chrome are
The solver's analytic tests shown in Model notes are read from public/floodtwin/data/validation.json.

Usage:  python tools/build_stormtwin_surge.py [--fresh] [step ...]
Needs:  numpy, scipy, pyproj, shapely, rasterio, pillow, numba, requests, laspy with lazrs, pymupdf
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from pyproj import Transformer

try:
    from numba import njit, prange
except ImportError:          # only the city step needs numba
    njit, prange = None, range

ROOT = Path(__file__).resolve().parents[1]
WORK = os.environ.get("STORMTWIN_SURGE_WORK", str(ROOT / "tools" / ".capture" / "stormtwin_surge"))
RAW = os.path.join(WORK, "data", "raw")
PROC = os.path.join(WORK, "data", "processed")
WEB = os.path.join(WORK, "web", "data")
RUNS = os.path.join(WORK, "runs")
OUT = os.environ.get("STORMTWIN_SURGE_OUT", str(ROOT / "public" / "stormtwin" / "surge" / "data"))
# default: the FloodTwin project checked out next to this one
FLOODTWIN = Path(os.environ.get("ECI_FLOODTWIN", ROOT.parent / "floodtwin" / "web"))
FV_MODEL = os.environ.get("FLOODVULN_MODEL", str(FLOODTWIN.parent / "data" / "raw" / "floodvuln_model.json"))
FLOODTWIN_VALIDATION = str(ROOT / "public" / "floodtwin" / "data" / "validation.json")
UA = {"User-Agent": "StormTwin-data-build/1.0 (flood simulation demo)"}

# ---------------------------------------------------------------------------------------------- the model area
# Mexico Beach, Florida, and the Gulf of Mexico in front of it. All data are projected to NAD83 / UTM zone 16N
# (EPSG:26916) on one grid whose origin is a multiple of 8 m, so the 1, 2, 4 and 8 m grids nest exactly.
# Elevations are metres above NAVD88.
EPSG = 26916
# the town along US 98 from its western limit to the county line in the east, the canal, the pine flatwoods
# behind the town and the Gulf in front of it
LON_W, LON_E = -85.4470, -85.3930
LAT_S, LAT_N = 29.9250, 29.9640
_fwd = Transformer.from_crs(4326, EPSG, always_xy=True)
_inv = Transformer.from_crs(EPSG, 4326, always_xy=True)


def to_utm(lon, lat):
    return _fwd.transform(lon, lat)


def to_lonlat(x, y):
    return _inv.transform(x, y)


def _snap(v, step, up):
    return (math.ceil(v / step) if up else math.floor(v / step)) * step


def grid():
    """Corners of the model area in UTM, snapped outward to 8 m."""
    xs, ys = zip(*(to_utm(lo, la) for lo in (LON_W, LON_E) for la in (LAT_S, LAT_N)))
    x0, x1 = _snap(min(xs), 8, False), _snap(max(xs), 8, True)
    y0, y1 = _snap(min(ys), 8, False), _snap(max(ys), 8, True)
    return {"epsg": EPSG, "x0": x0, "y0": y0, "x1": x1, "y1": y1, "width_m": x1 - x0, "height_m": y1 - y0}


def _ambient_occlusion(surf, res, ndir, steps, step_m):
    """Share of the sky seen from each cell of a surface (compiled with numba in the city step)."""
    rows, cols = surf.shape
    out = np.ones((rows, cols), np.float32)
    for r in prange(rows):
        for c in range(cols):
            z0 = surf[r, c]
            acc = 0.0
            for k in range(ndir):
                a = 2.0 * math.pi * k / ndir
                dx, dy = math.cos(a), math.sin(a)
                best = 0.0
                for s in range(1, steps + 1):
                    dist = s * step_m
                    cc = int(c + dx * dist / res); rr = int(r + dy * dist / res)
                    if cc < 0 or rr < 0 or cc >= cols or rr >= rows:
                        break
                    t = (surf[rr, cc] - z0) / dist
                    if t > best:
                        best = t
                elev = math.atan(best)
                acc += 1.0 - math.sin(elev)
            out[r, c] = acc / ndir
    return out


# ================================================================================================== the steps

def step_dem():
    """Download the pre-storm 1 m bare-earth DEM for the domain from the USGS 3DEP
    dynamic elevation service (public domain), in tiles, and mosaic it.

    The service's default mosaic at Mexico Beach is the lidar flown after the storm
    (FL_HurricaneMichael_2020). The request is locked to the rasters of the survey
    flown before it (FL_Lower_Choctawhatchee_2017, May 2017).

        Writes data/raw/dem_1m.npy (float32, metres NAVD88, NaN = no data,
                                   row 0 = north edge), data/raw/dem_1m.json
    """
    import rasterio
    import requests


    BASE = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer"
    PROJECT = "FL_Lower_Choctawhatchee_2017"
    RES = 1.0
    TILE = 2048


    def raster_ids(g):
        q = {"where": f"Name LIKE '{PROJECT}%'", "geometry": f"{g['x0']},{g['y0']},{g['x1']},{g['y1']}", "geometryType": "esriGeometryEnvelope",
             "inSR": g["epsg"], "spatialRel": "esriSpatialRelIntersects", "outFields": "OBJECTID,Name,AcquisitionDate,StartDate,EndDate,Resolution_X,pubdate,URL",
             "returnGeometry": "false", "f": "json"}
        j = requests.get(BASE + "/query", params=q, headers=UA, timeout=180).json()
        feats = [f["attributes"] for f in j.get("features", [])]
        if not feats:
            raise SystemExit(f"no rasters of {PROJECT} in the domain: {str(j)[:300]}")
        return feats


    def fetch(bbox, w, h, ids, epsg, tries=8):
        q = {"bbox": ",".join(f"{v:.3f}" for v in bbox), "bboxSR": epsg, "imageSR": epsg, "size": f"{w},{h}", "format": "tiff", "pixelType": "F32",
             "noData": -9999, "noDataInterpretation": "esriNoDataMatchAny", "interpolation": "RSP_BilinearInterpolation",
             "mosaicRule": json.dumps({"mosaicMethod": "esriMosaicLockRaster", "lockRasterIds": ids}), "f": "image"}
        for k in range(tries):
            try:
                r = requests.get(BASE + "/exportImage", params=q, headers=UA, timeout=240)
                r.raise_for_status()
                with rasterio.MemoryFile(r.content) as mf, mf.open() as ds:
                    a = ds.read(1).astype(np.float32)
                    nod = ds.nodata
                if a.shape != (h, w):
                    raise ValueError(f"shape {a.shape} != {(h, w)}")
                if nod is not None:
                    a[a == nod] = np.nan
                return a
            except Exception as e:  # noqa: BLE001
                print("   retry", k + 1, str(e)[:160], flush=True)
                time.sleep(4 * (k + 1))
        raise SystemExit("DEM tile failed")


    def main():
        os.makedirs(RAW, exist_ok=True)
        g = grid()
        items = raster_ids(g)
        ids = [a["OBJECTID"] for a in items]
        print(f"{PROJECT}: {len(ids)} rasters; acquisition", sorted({time.strftime('%Y-%m-%d', time.gmtime(a['AcquisitionDate'] / 1000)) for a in items if a.get("AcquisitionDate")}))
        W = int(round(g["width_m"] / RES))
        H = int(round(g["height_m"] / RES))
        dem = np.full((H, W), np.nan, np.float32)
        for r0 in range(0, H, TILE):
            for c0 in range(0, W, TILE):
                h, w = min(TILE, H - r0), min(TILE, W - c0)
                x0 = g["x0"] + c0 * RES
                y1 = g["y1"] - r0 * RES
                print(f"tile rows {r0}:{r0 + h} cols {c0}:{c0 + w}", flush=True)
                dem[r0:r0 + h, c0:c0 + w] = fetch((x0, y1 - h * RES, x0 + w * RES, y1), w, h, ids, g["epsg"])
        bad = ~np.isfinite(dem) | (dem < -50) | (dem > 500)
        dem[bad] = np.nan
        np.save(os.path.join(RAW, "dem_1m.npy"), dem)
        meta = {**g, "res": RES, "rows": H, "cols": W, "nodata_cells": int(bad.sum()), "min": float(np.nanmin(dem)), "max": float(np.nanmax(dem)),
                "source": BASE + "/exportImage", "project": PROJECT,
                "acquired": sorted({time.strftime('%Y-%m-%d', time.gmtime(a['AcquisitionDate'] / 1000)) for a in items if a.get("AcquisitionDate")}),
                "rasters": [a["Name"] for a in items][:40], "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        json.dump(meta, open(os.path.join(RAW, "dem_1m.json"), "w"), indent=1)
        print({k: meta[k] for k in ("rows", "cols", "nodata_cells", "min", "max", "acquired")})

    main()

def step_lidar():
    """Download the pre-storm USGS 3DEP lidar points (public domain) for the domain
    from the Entwine Point Tile archive on AWS (s3://usgs-lidar-public), survey
    FL_Lower_Choctawhatchee_2017 (flown May 2017), to about 0.8 m point spacing.

        Writes data/raw/lidar_2017.npz with x, y (EPSG:26916), z (m NAVD88),
                                   class, return number, number of returns
    """
    import laspy
    import requests
    from pyproj import Transformer


    BASE = "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/"
    RESOURCE = "FL_Lower_Choctawhatchee_2017"
    MAX_DEPTH = int(os.environ.get("ST_LIDAR_DEPTH", 15))
    G = grid()
    X0, Y0, X1, Y1 = G["x0"] - 60, G["y0"] - 60, G["x1"] + 60, G["y1"] + 60
    _session = requests.Session()


    def get(url, tries=6):
        for k in range(tries):
            try:
                r = _session.get(url, headers=UA, timeout=120)
                if r.status_code == 404:
                    return None
                r.raise_for_status()
                return r.content
            except Exception:  # noqa: BLE001
                if k == tries - 1:
                    raise
                time.sleep(3 * (k + 1))


    def main():
        res = RESOURCE
        ept = json.loads(get(BASE + res + "/ept.json"))
        srs = int(ept["srs"].get("horizontal") or 3857)
        to_ept = Transformer.from_crs(EPSG, srs, always_xy=True)
        to_utm = Transformer.from_crs(srs, EPSG, always_xy=True)
        xs, ys = to_ept.transform([X0, X1, X0, X1], [Y0, Y0, Y1, Y1])
        bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
        b = ept["bounds"]
        size0 = b[3] - b[0]

        keys, todo = {}, ["0-0-0-0"]
        while todo:
            hk = todo.pop()
            raw = get(f"{BASE}{res}/ept-hierarchy/{hk}.json")
            if raw is None:
                continue
            for k, cnt in json.loads(raw).items():
                d, x, y, z = map(int, k.split("-"))
                if d > MAX_DEPTH:
                    continue
                s = size0 / 2 ** d
                nx0, ny0 = b[0] + x * s, b[1] + y * s
                if nx0 > bx1 or nx0 + s < bx0 or ny0 > by1 or ny0 + s < by0:
                    continue
                if cnt == -1:
                    if k != hk:
                        todo.append(k)
                elif cnt > 0:
                    keys[k] = cnt
        print(f"{res}: {len(keys)} nodes to depth {MAX_DEPTH}, {sum(keys.values()):,} points in them", flush=True)

        def load(k):
            raw = get(f"{BASE}{res}/ept-data/{k}.laz")
            if raw is None:
                return None
            las = laspy.read(io.BytesIO(raw))
            x, y = np.asarray(las.x), np.asarray(las.y)
            m = (x >= bx0) & (x <= bx1) & (y >= by0) & (y <= by1)
            return (x[m], y[m], np.asarray(las.z)[m].astype(np.float32), np.asarray(las.classification)[m].astype(np.uint8),
                    np.asarray(las.return_number)[m].astype(np.uint8), np.asarray(las.number_of_returns)[m].astype(np.uint8))

        parts, done = [], 0
        with ThreadPoolExecutor(max_workers=16) as ex:
            for r in ex.map(load, list(keys)):
                if r is not None:
                    parts.append(r)
                done += 1
                if done % 250 == 0:
                    print(f"   {done}/{len(keys)}", flush=True)
        x = np.concatenate([p[0] for p in parts]); y = np.concatenate([p[1] for p in parts])
        ux, uy = to_utm.transform(x, y)
        m = (ux >= X0) & (ux <= X1) & (uy >= Y0) & (uy <= Y1)
        out = os.path.join(RAW, "lidar_2017.npz")
        np.savez_compressed(out, x=ux[m].astype(np.float64), y=uy[m].astype(np.float64),
                            z=np.concatenate([p[2] for p in parts])[m], cls=np.concatenate([p[3] for p in parts])[m],
                            rn=np.concatenate([p[4] for p in parts])[m], nr=np.concatenate([p[5] for p in parts])[m])
        cls = np.concatenate([p[3] for p in parts])[m]
        u, c = np.unique(cls, return_counts=True)
        json.dump({"resource": res, "url": BASE + res + "/ept.json", "max_depth": MAX_DEPTH, "points": int(m.sum()),
                   "classes": {int(a): int(b) for a, b in zip(u, c)}, "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
                  open(os.path.join(RAW, "lidar_2017.json"), "w"), indent=1)
        print(f"{res}: saved {int(m.sum()):,} points -> {out}; classes {dict(zip(u.tolist(), c.tolist()))}", flush=True)

    main()

def step_ortho():
    """Download pre-storm NAIP orthoimagery (USDA, public domain) for the domain:
    four bands (red, green, blue, near-infrared) at 1 m, flown 24 October and
    10 November 2017, eleven months before the storm.

    The service that serves the newest NAIP (USGS NAIPPlus) only holds the 2023
    flight, which shows the rebuilt town. The 2017 quarter quads are read from the
    NAIP archive on Microsoft's Planetary Computer through its public STAC and
    token endpoints.

        Writes data/raw/naip_1m.npy (uint8, H x W x 4, row 0 = north), naip_1m.json
    """
    import rasterio
    import requests
    from rasterio.enums import Resampling
    from rasterio.transform import from_origin
    from rasterio.warp import reproject


    STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
    SIGN = "https://planetarycomputer.microsoft.com/api/sas/v1/sign"
    RES = 1.0


    def main():
        g = grid()
        W, H = int(g["width_m"] / RES), int(g["height_m"] / RES)
        body = {"collections": ["naip"], "bbox": [LON_W, LAT_S, LON_E, LAT_N], "datetime": "2017-01-01T00:00:00Z/2018-10-09T00:00:00Z", "limit": 50}
        feats = requests.post(STAC, json=body, headers=UA, timeout=120).json()["features"]
        feats.sort(key=lambda f: f["properties"]["datetime"])
        print("quarter quads:", [(f["id"], f["properties"]["datetime"][:10]) for f in feats])
        dst_tr = from_origin(g["x0"], g["y1"], RES, RES)
        img = np.zeros((4, H, W), np.uint8)
        filled = np.zeros((H, W), bool)
        used = []
        for f in feats:
            href = requests.get(SIGN, params={"href": f["assets"]["image"]["href"]}, headers=UA, timeout=120).json()["href"]
            with rasterio.Env(GDAL_HTTP_USERAGENT=UA["User-Agent"], GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
                with rasterio.open(href) as src:
                    tile = np.zeros((4, H, W), np.uint8)
                    for b in range(4):
                        reproject(rasterio.band(src, b + 1), tile[b], dst_transform=dst_tr, dst_crs=f"EPSG:{EPSG}", resampling=Resampling.bilinear, dst_nodata=0)
            ok = tile.max(axis=0) > 0
            take = ok & ~filled
            img[:, take] = tile[:, take]
            filled |= ok
            used.append({"id": f["id"], "acquired": f["properties"]["datetime"][:10], "cells": int(take.sum())})
            print("  ", f["id"], "filled", int(take.sum()), flush=True)
        out = np.moveaxis(img, 0, -1)
        np.save(os.path.join(RAW, "naip_1m.npy"), out)
        json.dump({**g, "res": RES, "rows": H, "cols": W, "bands": ["red", "green", "blue", "nir"], "source": "https://planetarycomputer.microsoft.com/dataset/naip",
                   "tiles": used, "coverage": float(filled.mean()), "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
                  open(os.path.join(RAW, "naip_1m.json"), "w"), indent=1)
        print("done", out.shape, "coverage", round(float(filled.mean()), 3), "band means", out.reshape(-1, 4).mean(0).round(1))

    main()

def step_vectors():
    """Download the vector and event data for the domain.

      USACE National Structure Inventory (public domain): structures with values,
          occupancy, storeys, foundation type and first-floor height
      NOAA CO-OPS 8728690 Apalachicola and 8729108 Panama City: observed water level
          (NAVD88, 6 min) for Hurricane Michael, tide predictions, datums
      NOAA sea level rise projections at Apalachicola (2022 technical report)
      NOAA Atlas 14 point precipitation frequency at Mexico Beach
      FEMA National Flood Hazard Layer: effective flood zones and base flood elevations
    """
    import requests




    def http(url, data=None, tries=6, timeout=300):
        for k in range(tries):
            try:
                r = requests.post(url, data=data, headers=UA, timeout=timeout) if data is not None else requests.get(url, headers=UA, timeout=timeout)
                r.raise_for_status()
                return r.content
            except Exception as e:  # noqa: BLE001
                print("   retry", k + 1, str(e)[:120], flush=True)
                time.sleep(6 * (k + 1))
        raise SystemExit(f"failed: {url[:100]}")


    def save(name, obj, src):
        json.dump(obj, open(os.path.join(RAW, name), "w"))
        man = os.path.join(RAW, "manifest.json")
        m = json.load(open(man)) if os.path.exists(man) else {}
        m[name] = {"source": src, "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        json.dump(m, open(man, "w"), indent=1)


    def coops(station, product, extra=""):
        base = ("https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?application=stormtwin"
                f"&station={station}&time_zone=gmt&units=metric&format=json&datum=NAVD&begin_date=20181009&end_date=20181012")
        return json.loads(http(base + f"&product={product}{extra}")), base


    def main():
        os.makedirs(RAW, exist_ok=True)
        poly = f"{LON_W},{LAT_S},{LON_W},{LAT_N},{LON_E},{LAT_N},{LON_E},{LAT_S},{LON_W},{LAT_S}"
        nsi = json.loads(http("https://nsi.sec.usace.army.mil/nsiapi/structures?bbox=" + poly))
        print("NSI structures:", len(nsi["features"]))
        save("nsi.json", nsi, "https://nsi.sec.usace.army.mil/nsiapi/structures")

        gauges = {}
        for st, name in (("8728690", "Apalachicola, FL"), ("8729108", "Panama City, FL")):
            obs, base = coops(st, "water_level")
            pred, _ = coops(st, "predictions", "&interval=6")
            dat = json.loads(http(f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{st}/datums.json?units=metric"))
            gauges[st] = {"name": name, "observed": obs, "predicted": pred, "datums": dat}
            print(st, name, "observed:", len(obs.get("data", [])), "predicted:", len(pred.get("predictions", [])), "datums:", len(dat.get("datums", [])))
        save("noaa_michael.json", gauges, "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter")

        try:
            slr = json.loads(http("https://api.tidesandcurrents.noaa.gov/dpapi/prod/webapi/product/slr_projections.json?station=8728690&units=metric", tries=3))
            save("noaa_slr_8728690.json", slr, "https://api.tidesandcurrents.noaa.gov/dpapi/prod/")
            print("SLR projections rows:", len(slr.get("SlrProjections", slr if isinstance(slr, list) else [])))
        except SystemExit:
            print("SLR projections not available")

        a14 = http("https://hdsc.nws.noaa.gov/cgi-bin/hdsc/new/cgi_readH5.py?lat=29.9480&lon=-85.4180"
                   "&type=pf&data=depth&units=metric&series=pds").decode("utf-8", "replace")
        save("atlas14.json", {"raw": a14}, "https://hdsc.nws.noaa.gov/pfds/")
        print("Atlas 14:", len(a14), "chars")

        nfhl = ("https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query?"
                + urllib.parse.urlencode({"geometry": f"{LON_W},{LAT_S},{LON_E},{LAT_N}", "geometryType": "esriGeometryEnvelope",
                                          "inSR": 4326, "outSR": 4326, "spatialRel": "esriSpatialRelIntersects",
                                          "outFields": "FLD_ZONE,ZONE_SUBTY,STATIC_BFE,SFHA_TF", "f": "geojson"}))
        z = json.loads(http(nfhl))
        print("FEMA flood zone polygons:", len(z.get("features", [])))
        save("fema_zones.json", z, nfhl.split("?")[0])

    main()

def step_reports():
    """Read the surveyed water levels and the damage counts out of the three published reports.

      NHC Tropical Cyclone Report AL142018 (Beven, Berg and Hagen, 2019)
          table 3: the USGS storm-tide sensor at the Mexico Beach pier (FLBAY03283) and the USGS high-water
          marks listed for Mexico Beach, storm tide in ft NAVD88 (positions printed to 0.01 degree only);
          the count of buildings damaged and destroyed in the town.
      USGS Open-File Report 2019-1059 (Byrne, 2019)
          table 2: the "representative sample" of high-water marks, with positions to 0.0001 degree.
      Kennedy and others (2020), J. Waterway, Port, Coastal, Ocean Eng. 146(5), 05020004 (open copy, CC BY 4.0)
          table 1: the marks measured by the authors' own survey, m NAVD88, with positions;
          the text: the peak of their 15-minute mean of the pier gauge and the highest wave crest it recorded.

    Nothing is typed in: every value is read from the documents, and the script stops if a table does not
    read as expected.

        Writes data/raw/marks.json
    """
    import pymupdf
    import requests


    DOCS = {
        "tcr": ("AL142018_Michael.pdf", "https://www.nhc.noaa.gov/data/tcr/AL142018_Michael.pdf"),
        "ofr": ("ofr20191059.pdf", "https://pubs.usgs.gov/of/2019/1059/ofr20191059.pdf"),
        "kennedy": ("kennedy2020.pdf", "https://vtechworks.lib.vt.edu/bitstreams/80dfa48a-f618-4f44-8322-9cc2445d3374/download"),
    }
    NUM = lambda s: float(s.replace("−", "-"))  # noqa: E731


    def open_doc(key):
        name, url = DOCS[key]
        path = os.path.join(RAW, name)
        if not os.path.exists(path):
            r = requests.get(url, headers=UA, timeout=300)
            r.raise_for_status()
            open(path, "wb").write(r.content)
        return pymupdf.open(path)


    def flat(doc):
        return re.sub(r"\s+", " ", " ".join(p.get_text() for p in doc))


    def line_of(words, w, tol=3.0):
        yc = (w[1] + w[3]) / 2
        return sorted((v for v in words if abs((v[1] + v[3]) / 2 - yc) < tol), key=lambda v: v[0])


    def tcr():
        doc = open_doc("tcr")
        marks, sensor = [], None
        for page in doc:
            words = page.get_text("words")
            for w in words:
                m = re.fullmatch(r"\((FLBAY\d{5})\)", w[4])
                if not m:
                    continue
                yc = (w[1] + w[3]) / 2
                label = " ".join(v[4] for v in sorted((v for v in words if -16 < (v[1] + v[3]) / 2 - yc < -3 and v[0] < 300), key=lambda v: v[0]))
                if not label.startswith("Mexico Beach"):
                    continue
                vals = [v[4] for v in line_of(words, w) if re.fullmatch(r"\d+\.\d+", v[4]) and v[0] > 400]
                if m.group(1) == "FLBAY03283":
                    sensor = {"site": m.group(1), "storm_tide_ft": float(vals[0])}
                else:
                    marks.append({"site": m.group(1), "ft": float(vals[0]), "inundation_ft_agl": float(vals[1])})
        text = flat(doc)
        d = re.search(r"In Mexico Beach, ([\d,]+) buildings out of ([\d,]+) in the town were reported damaged, with ([\d,]+) of those reported destroyed", text)
        f = re.search(r"recorded a wave-filtered water elevation of ([\d.]+) ft above the North American Vertical Datum of 1988", text)
        if not (sensor and d and f and len(marks) >= 5):
            raise SystemExit("the hurricane report did not read as expected")
        if abs(float(f.group(1)) - sensor["storm_tide_ft"]) > 1e-6:
            raise SystemExit("the sensor's peak differs between the text and table 3 of the hurricane report")
        n = lambda s: int(s.replace(",", ""))  # noqa: E731
        return {"sensor": sensor, "marks": marks, "damage": {"damaged": n(d.group(1)), "town_buildings": n(d.group(2)), "destroyed": n(d.group(3))}}


    def ofr():
        doc = open_doc("ofr")
        out = []
        for page in doc:
            words = page.get_text("words")
            for w in words:
                if not re.fullmatch(r"FLBAY\d{5}", w[4]):
                    continue
                toks = [v[4] for v in line_of(words, w)]
                if toks[1:3] != ["Mexico", "Beach"]:
                    continue
                lat, lon, ft, unc = (NUM(t) for t in toks[3:7])
                out.append({"site": toks[0], "lat": lat, "lon": lon, "ft": ft, "uncertainty_ft": unc})
        if not out:
            raise SystemExit("table 2 of the USGS report did not read as expected")
        return out


    def kennedy_gauge(text):
        a = re.search(r"a 15 min average of these water levels which will be taken as the surge elevation", text)
        b = re.search(r"reaching a surge peak of ([\d.]+) m", text)
        c = re.search(r"maximum wave crest of ([\d.]+) m \(([\d.]+) ft\)", text)
        if not (a and b and c):
            raise SystemExit("the gauge figures of Kennedy and others did not read as expected")
        return {"surge_peak_m": float(b.group(1)), "surge": "15-minute moving average of the water level", "wave_crest_m": float(c.group(1)), "wave_crest_ft": float(c.group(2))}


    def kennedy():
        text = flat(open_doc("kennedy"))
        i = text.find("Table 1. HWMs measured during this study")
        j = text.find("Source:", i)
        if i < 0 or j < 0:
            raise SystemExit("table 1 of Kennedy and others did not read as expected")
        rows = re.findall(r"(\d{2}\.\d{6})\s+([−-]\d{2}\.\d{6})\s+(\d+\.\d{2})\s+(.*?)(?=\s+\d{2}\.\d{6}\s|$)", text[i:j])
        if len(rows) < 10:
            raise SystemExit("table 1 of Kennedy and others did not read as expected")
        return [{"row": k, "lat": float(la), "lon": NUM(lo), "m": float(z), "what": what.strip()} for k, (la, lo, z, what) in enumerate(rows, start=1)], kennedy_gauge(text)


    def main():
        os.makedirs(RAW, exist_ok=True)
        marks, gauge = kennedy()
        out = {"tcr": tcr(), "ofr": ofr(), "kennedy": marks, "kennedy_gauge": gauge,
               "sources": {k: {"file": v[0], "url": v[1]} for k, v in DOCS.items()},
               "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        json.dump(out, open(os.path.join(RAW, "marks.json"), "w"), indent=1)
        print("sensor:", out["tcr"]["sensor"], "| damage:", out["tcr"]["damage"])
        print("NHC table 3, Mexico Beach:", [(m["site"], m["ft"]) for m in out["tcr"]["marks"]])
        print("USGS table 2, Mexico Beach:", [(m["site"], m["lat"], m["lon"], m["ft"]) for m in out["ofr"]])
        print("Kennedy table 1:", len(out["kennedy"]), "marks;", sorted({m["what"] for m in out["kennedy"]}))
        print("Kennedy, the gauge:", out["kennedy_gauge"])

    main()

def step_sensor():
    """Read the USGS storm-tide record at Mexico Beach off its published plot.

    The record of USGS storm-tide sensor FLBAY03283 (Mexico Beach pier) is printed
    as figure 6 of the National Hurricane Center's Tropical Cyclone Report for
    Hurricane Michael (AL142018, image courtesy of the USGS). The low-pass
    filtered ("storm tide") curve is traced from that image: the axes are located
    from the plot's own grid lines, and the peak is pinned to the value the report
    gives (15.55 ft NAVD88, read from its table 3 by the reports step) at the time
    printed on the plot (17:39 UTC on 10 October 2018).

    The sensor sat at 7.0 ft NAVD88, so the record only exists while the water
    was above that. Once the water has fallen back to the sensor the plotted
    curve runs along that floor, so the falling limb ends at the first point
    within 0.3 ft of it.

        Writes data/raw/sensor_flbay03283.json
    """
    import pymupdf
    import requests
    from PIL import Image


    TCR = "https://www.nhc.noaa.gov/data/tcr/AL142018_Michael.pdf"
    PEAK_MIN = 17 * 60 + 39                           # the time of the peak, printed on the plot (UTC)
    FLOOR_FT = 7.0                                    # the "minimum recordable water elevation" line of the plot
    TAIL_FT = 0.3                                     # the falling limb is used until it comes this close to that floor


    def figure():
        path = os.path.join(RAW, "AL142018_Michael.pdf")
        if not os.path.exists(path):
            open(path, "wb").write(requests.get(TCR, headers=UA, timeout=240).content)
        doc = pymupdf.open(path)
        for page in doc:
            if "Figure 6." in page.get_text() and "wave-filtered" in page.get_text():
                xref = max(page.get_images(full=True), key=lambda i: i[2] * i[3])[0]
                pix = pymupdf.Pixmap(doc, xref)
                if pix.n - pix.alpha >= 4:
                    pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                return np.array(Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")).astype(int)
        raise SystemExit("figure 6 not found in the report")


    def main():
        M = json.load(open(os.path.join(RAW, "marks.json")))
        PEAK_FT = M["tcr"]["sensor"]["storm_tide_ft"]
        im = figure()
        r, g, b = im[..., 0], im[..., 1], im[..., 2]
        # grid lines of the plot: long runs of mid-grey
        grey = (abs(r - g) < 8) & (abs(g - b) < 8) & (r > 120) & (r < 200)
        rows = np.flatnonzero(grey[:, 200:1280].sum(1) > 700)
        cols = np.flatnonzero(grey[220:760, :].sum(0) > 350)
        rows = [int(v) for k, v in enumerate(rows) if k == 0 or v - rows[k - 1] > 3]
        cols = [int(v) for k, v in enumerate(cols) if k == 0 or v - cols[k - 1] > 3]
        # the frame is the first and last row; between them the labelled lines run 22.5 ... 7.5 ft
        yl = rows[1:-1]
        assert len(yl) == 7 and len(cols) == 7, (rows, cols)
        px_per_ft = (yl[-1] - yl[0]) / 15.0
        ft = lambda y: 7.5 + (yl[-1] - y) / px_per_ft
        min_per_px = 6 * 288 / (cols[-1] - cols[0])
        tmin = lambda x: 288 + (x - cols[0]) * min_per_px          # minutes after 00:00 UTC on 10 October 2018
        blue = (b - r > 60) & (b > 100) & (g < 140) & (g > 50)
        xpk = cols[0] + (PEAK_MIN - 288) / min_per_px
        rise, fall = [], []
        for y in range(int(yl[0]), int(yl[-1]) + 12):
            level = ft(y)
            if level > PEAK_FT - 0.25 or level < FLOOR_FT + 0.12:
                continue                                            # the marker at the peak; the floor of the sensor
            xs = np.flatnonzero(blue[y, int(xpk) - 70:int(xpk) + 110]) + int(xpk) - 70
            left, right = xs[xs < xpk - 3], xs[xs > xpk + 3]
            if len(left):
                rise.append((tmin(left.min()), level))
            if len(right):
                fall.append((tmin(right.max()), level))
        rise.sort(); fall.sort()
        # the limbs are monotone: drop points that break it (pixels of the grey trace under the curve)
        def monotone(pts, up):
            out = []
            for t, v in pts:
                if not out or (v > out[-1][1] if up else v < out[-1][1]):
                    out.append((t, v))
            return out
        rise, fall = monotone(rise, True), monotone(fall, False)
        # once the water has fallen back to the sensor, the plotted curve runs along the sensor's floor: the record
        # ends at the first point within TAIL_FT of that floor, and the events step completes the tail from there
        cut = next((k for k, (_, v) in enumerate(fall) if v <= FLOOR_FT + TAIL_FT), len(fall) - 1)
        dropped = len(fall) - (cut + 1)
        fall = fall[:cut + 1]
        print(f"   falling limb ends at {int(fall[-1][0] // 60):02d}:{int(fall[-1][0] % 60):02d} UTC, {fall[-1][1]:.2f} ft; {dropped} later points along the floor left out")
        pts = rise + [(float(PEAK_MIN), PEAK_FT)] + fall
        out = {"site": "USGS STN FLBAY03283, Mexico Beach pier", "lat": 29.9490, "lon": -85.4246, "datum": "NAVD88", "units": "ft",
               "series": "storm tide (low-pass filtered water elevation)", "t0": "2018-10-10T00:00:00Z",
               "peak": {"ft": PEAK_FT, "t_min": PEAK_MIN}, "unfiltered_peak_ft": M["kennedy_gauge"]["wave_crest_ft"], "floor_ft": FLOOR_FT, "tail_ft": TAIL_FT,
               "t_min": [round(t, 1) for t, _ in pts], "ft": [round(v, 2) for _, v in pts],
               "calibration": {"px_per_ft": px_per_ft, "min_per_px": min_per_px, "grid_rows": yl, "grid_cols": cols},
               "source": TCR, "figure": "Figure 6 (image courtesy of the USGS)", "retrieved": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        json.dump(out, open(os.path.join(RAW, "sensor_flbay03283.json"), "w"), indent=1)
        print("points", len(pts), "rise", len(rise), "fall", len(fall))
        for t, v in pts[::12]:
            print(f"   {int(t // 60):02d}:{int(t % 60):02d} UTC  {v:5.2f} ft  {v * 0.3048:5.2f} m")
        above = [t for t, v in pts if v >= 12]
        print("above 12 ft (3.66 m) for", round(max(above) - min(above)), "minutes")

    main()

def step_surface():
    """First-return surface and return statistics at 1 m from the 2017 lidar points.

        Writes data/processed/surface.npz
            dsm    highest first return per cell (m NAVD88, NaN where no point), row 0 = north
            multi  share of points in the cell that come from multi-return pulses (vegetation)
            count  points per cell
    """
    def main():
        os.makedirs(PROC, exist_ok=True)
        g = grid()
        rows, cols = int(g["height_m"]), int(g["width_m"])
        d = np.load(os.path.join(RAW, "lidar_2017.npz"))
        x, y, z, cls, rn, nr = d["x"], d["y"], d["z"], d["cls"], d["rn"], d["nr"]
        c = np.floor(x - g["x0"]).astype(np.int64)
        r = np.floor(g["y1"] - y).astype(np.int64)
        ok = (r >= 0) & (r < rows) & (c >= 0) & (c < cols) & ~np.isin(cls, [7, 18])
        idx = (r[ok] * cols + c[ok])
        z, cls, rn, nr = z[ok], cls[ok], rn[ok], nr[ok]
        del x, y, r, c
        n = rows * cols
        count = np.bincount(idx, minlength=n).astype(np.int32)
        multi = np.bincount(idx, weights=(nr > 1), minlength=n) / np.maximum(count, 1)
        first = rn == 1
        order = np.argsort(idx[first], kind="stable")
        si, sz = idx[first][order], z[first][order]
        starts = np.flatnonzero(np.r_[True, si[1:] != si[:-1]])
        dsm = np.full(n, np.nan, np.float32)
        dsm[si[starts]] = np.maximum.reduceat(sz, starts)
        # ground returns against the bare-earth DEM: checks the vertical unit and datum of the points
        dem = np.load(os.path.join(RAW, "dem_1m.npy")).ravel()
        gm = cls == 2
        gsum = np.bincount(idx[gm], weights=z[gm], minlength=n); gcnt = np.bincount(idx[gm], minlength=n)
        both = (gcnt > 0) & np.isfinite(dem)
        diff = gsum[both] / gcnt[both] - dem[both]
        stats = {"points_used": int(ok.sum()), "cells_with_points": float((count > 0).mean()), "points_per_m2_on_land": float(count[np.isfinite(dem)].mean()),
                 "ground_minus_dem_m": {"median": float(np.median(diff)), "p05": float(np.percentile(diff, 5)), "p95": float(np.percentile(diff, 95))}}
        np.savez_compressed(os.path.join(PROC, "surface.npz"), dsm=dsm.reshape(rows, cols), multi=multi.reshape(rows, cols).astype(np.float32), count=count.reshape(rows, cols))
        json.dump(stats, open(os.path.join(PROC, "surface_meta.json"), "w"), indent=1)
        print(json.dumps(stats, indent=1))

    main()

def step_terrain():
    """Build the terrain assets for the browser from the raw downloads.

    Outputs in web/data/ (all rasters: row 0 = south edge, little-endian):
      dem_2m.bin.gz    uint16 row-delta encoded, z = v * 0.01 - 30  (m NAVD88)
      land_2m.bin.gz   uint8 land cover: 0 paved, 1 sea (boundary), 2 grass and scrub,
                       3 tree canopy, 4 bare sand
      fema_2m.bin.gz   uint8 FEMA effective zone: 0 none/X, 1 0.2% (X shaded),
                       2 AE, 3 VE  (+ base flood elevations in meta)
      ortho_1m.webp    NAIP true colour at 1 m (row 0 = north, as an image)
    and data/processed/terrain.npz with the full-resolution layers used by the
    building and tree builders.
    """
    from PIL import Image, ImageDraw
    from scipy import ndimage


    Z_OFF, Z_SCALE = 30.0, 0.01
    SEA_BED = -1.5          # m NAVD88 drawn under the Gulf; the lidar has no bathymetry and the model needs none there


    def block_mean(a, f):
        h, w = a.shape[0] // f * f, a.shape[1] // f * f
        return a[:h, :w].reshape(h // f, f, w // f, f, *a.shape[2:]).mean(axis=(1, 3))


    def write_gz(name, arr):
        """Rows south-to-north, little-endian, gzip."""
        with gzip.open(os.path.join(WEB, name), "wb", compresslevel=9) as fh:
            fh.write(np.ascontiguousarray(arr[::-1]).astype(arr.dtype.newbyteorder("<")).tobytes())
        return os.path.getsize(os.path.join(WEB, name))


    def encode_dem(z2):
        """Quantise to 1 cm and delta-encode each row (west to east)."""
        q = np.round((z2 + Z_OFF) / Z_SCALE).astype(np.int32)
        flipped = q[::-1]                      # row 0 = south
        d = np.empty_like(flipped)
        d[:, 0] = flipped[:, 0]
        d[:, 1:] = np.diff(flipped, axis=1)
        zz = ((d << 1) ^ (d >> 31)).astype(np.uint32)     # zigzag
        assert zz.max() < 65536
        with gzip.open(os.path.join(WEB, "dem_2m.bin.gz"), "wb", compresslevel=9) as fh:
            fh.write(zz.astype("<u2").tobytes())
        return os.path.getsize(os.path.join(WEB, "dem_2m.bin.gz"))


    def sea_mask(dem1):
        """The Gulf is the largest area without lidar ground, plus the strip of
        hydro-flattened water in front of the beach (below +0.3 m, connected to
        the Gulf and within 160 m of it). The canal and the lagoons behind the town
        stay as terrain: they fill from the Gulf through the canal mouth, they are
        not a boundary."""
        void = ~np.isfinite(dem1)
        lab, n = ndimage.label(void)
        sizes = ndimage.sum(void, lab, index=np.arange(1, n + 1))
        gulf = lab == (1 + int(np.argmax(sizes)))
        near = ndimage.distance_transform_edt(~gulf) <= 160
        low = np.isfinite(dem1) & (dem1 < 0.3) & near
        lab2, _ = ndimage.label(low | gulf)
        sea = lab2 == lab2[tuple(np.argwhere(gulf)[0])]
        return sea & (gulf | low), gulf


    def fema_raster(g, shape, res):
        from shapely.geometry import shape as shp
        from shapely.ops import transform
        z = json.load(open(os.path.join(RAW, "fema_zones.json")))
        H, W = shape
        img = Image.new("L", (W, H), 0)
        dr = ImageDraw.Draw(img)
        bfes = {}
        feats = []
        for f in z["features"]:
            p = f["properties"]
            code = 3 if p["FLD_ZONE"] == "VE" else 2 if p["FLD_ZONE"] in ("AE", "A", "AO") else (
                1 if p.get("ZONE_SUBTY") and "0.2" in str(p.get("ZONE_SUBTY")) else 0)
            if code == 0:
                continue
            feats.append((code, p, shp(f["geometry"])))
            if code >= 2 and p.get("STATIC_BFE") and p["STATIC_BFE"] > -9000:
                bfes.setdefault(p["FLD_ZONE"], set()).add(float(p["STATIC_BFE"]))
        for code, p, geom in sorted(feats, key=lambda t: t[0]):
            geom = transform(lambda x, y, zz=None: to_utm(x, y), geom)
            polys = geom.geoms if hasattr(geom, "geoms") else [geom]
            for poly in polys:
                for ring, fill in [(poly.exterior, code)] + [(r, 0) for r in poly.interiors]:
                    xs, ys = ring.xy
                    pts = [((x - g["x0"]) / res, (g["y1"] - y) / res) for x, y in zip(xs, ys)]
                    if len(pts) > 2:
                        dr.polygon(pts, fill=fill)
        return np.array(img, np.uint8), {k: sorted(v) for k, v in bfes.items()}


    def main():
        os.makedirs(WEB, exist_ok=True); os.makedirs(PROC, exist_ok=True)
        g = grid()
        raw = np.load(os.path.join(RAW, "dem_1m.npy"))
        naip = np.load(os.path.join(RAW, "naip_1m.npy"))
        surf = np.load(os.path.join(PROC, "surface.npz"))

        sea1, gulf1 = sea_mask(raw)
        # voids on land (ponds, a few gaps): take the nearest surveyed ground
        hole = ~np.isfinite(raw) & ~gulf1
        idx = ndimage.distance_transform_edt(~np.isfinite(raw), return_distances=False, return_indices=True)
        dem1 = raw.copy()
        dem1[hole] = raw[tuple(idx)][hole]
        dem1[gulf1] = SEA_BED
        dem1 = dem1.astype(np.float32)

        # canopy height above ground from the lidar surface
        ndsm1 = np.where(np.isfinite(surf["dsm"]), surf["dsm"] - dem1, 0).astype(np.float32)
        ndsm1[sea1] = 0
        ndsm1 = np.clip(ndsm1, 0, 60)

        rgbn = naip.astype(np.float32)                                   # 1 m, 4 bands
        have = naip.max(axis=2) > 0
        ndvi1 = np.where(have, (rgbn[..., 3] - rgbn[..., 0]) / np.maximum(rgbn[..., 3] + rgbn[..., 0], 1), 0).astype(np.float32)
        bright1 = rgbn[..., :3].mean(axis=2)

        dem2 = block_mean(dem1, 2).astype(np.float32)
        sea2 = block_mean(sea1.astype(np.float32), 2) > 0.5
        ndvi2 = block_mean(ndvi1, 2)
        canopy2 = block_mean((ndsm1 > 2.5) & (ndvi1 > 0.18), 2)
        bright2 = block_mean(bright1, 2)
        land2 = np.zeros(dem2.shape, np.uint8)
        land2[(ndvi2 <= 0.22) & (bright2 > 165)] = 4          # bare sand: beach, dunes, unpaved lots
        land2[ndvi2 > 0.22] = 2                               # grass and scrub
        land2[canopy2 > 0.5] = 3                              # pine and oak canopy
        land2[sea2] = 1

        fema2, bfes = fema_raster(g, dem2.shape, 2.0)

        # orthophoto: gentle contrast and white balance for display; the Gulf beyond the image edge takes the sea colour
        rgb = rgbn[..., :3].copy()
        seacol = np.median(rgb[sea1 & have], axis=0)
        rgb[~have] = seacol
        lo = np.percentile(rgb[~sea1 & have], 1, axis=0)
        hi = np.percentile(rgb[~sea1 & have], 99.5, axis=0)
        rgbs = np.clip((rgb - lo) / (hi - lo), 0, 1) ** 0.92
        Image.fromarray((rgbs * 255).astype(np.uint8)).save(os.path.join(WEB, "ortho_1m.webp"), quality=80, method=6)

        sizes = {"dem_2m.bin.gz": encode_dem(dem2), "land_2m.bin.gz": write_gz("land_2m.bin.gz", land2),
                 "fema_2m.bin.gz": write_gz("fema_2m.bin.gz", fema2),
                 "ortho_1m.webp": os.path.getsize(os.path.join(WEB, "ortho_1m.webp"))}
        np.savez_compressed(os.path.join(PROC, "terrain.npz"), dem1=dem1, sea1=sea1, ndvi1=ndvi1, ndsm1=ndsm1,
                            dem2=dem2, land2=land2, fema2=fema2)
        land = ~sea1
        meta = {"grid": g, "res2": 2.0, "rows2": int(dem2.shape[0]), "cols2": int(dem2.shape[1]),
                "dem_encoding": {"offset": Z_OFF, "scale": Z_SCALE, "delta": "row", "zigzag": True},
                "fema_bfe_ft": bfes, "files": sizes,
                "stats": {"sea_km2": float(sea1.sum() / 1e6), "land_km2": float(land.sum() / 1e6), "land_min": float(dem1[land].min()),
                          "land_max": float(dem1[land].max()), "land_holes_filled": int(hole.sum()),
                          "cover_share": {k: float((land2 == v).mean()) for k, v in (("paved", 0), ("sea", 1), ("grass", 2), ("tree", 3), ("sand", 4))}}}
        json.dump(meta, open(os.path.join(PROC, "terrain_meta.json"), "w"), indent=1)
        print(json.dumps(meta, indent=1))

    main()

def step_city():
    """Buildings, trees and ground occlusion for the browser, as they stood before the storm.

    Buildings: outlines are derived from the May 2017 lidar surface (roof returns
      at least 2.2 m above the ground that are single-return, not vegetated in the
      2017 imagery, and form a patch of 40 m2 or more). Today's map cannot be used:
      it shows the town as rebuilt. Roof height = 90th percentile of the surface
      inside the outline. Attributes come from the nearest USACE National Structure
      Inventory point, mapped to a FloodVuln Global archetype; an outline without
      an inventory point carries no value.
    Trees: lidar canopy peaks where the imagery shows vegetation, near the town.
    Ground occlusion: horizon-based ambient occlusion of the terrain + buildings.

    Outputs in web/data/: buildings.json, trees.json, cars.json (empty: no parked
    cars are placed), ao_2m.webp, bldg_2m.bin.gz (building cover fraction 0-255
    per 2 m cell, row 0 = south).
    """
    if njit is None:
        raise SystemExit("the city step needs numba")
    ambient_occlusion = njit(parallel=True)(_ambient_occlusion)
    import rasterio.features
    from affine import Affine
    from PIL import Image, ImageDraw
    from scipy import ndimage
    from shapely.affinity import scale
    from shapely.geometry import MultiPolygon, Point, Polygon, shape
    from shapely.strtree import STRtree


    G = grid()
    X0, Y0, W, H = G["x0"], G["y0"], G["width_m"], G["height_m"]
    FT = 0.3048
    MIN_AREA = 40.0
    MAX_TREES = 26000
    FRONT_M = 200.0        # buildings within this distance of the water's edge form the beachfront belt


    def building_outlines(ndsm, multi, ndvi, sea, count):
        """Roof patches in the lidar surface, as simple polygons in local metres (y up)."""
        roof = (ndsm >= 2.2) & (ndsm < 45) & (multi < 0.35) & (ndvi < 0.25) & ~sea & (count > 0)
        roof = ndimage.binary_opening(roof, structure=np.ones((3, 3), bool))
        roof = ndimage.binary_closing(roof, structure=np.ones((3, 3), bool))
        roof = ndimage.binary_fill_holes(roof)
        lab, n = ndimage.label(roof)
        area = ndimage.sum(roof, lab, index=np.arange(1, n + 1))
        keep = np.zeros(n + 1, bool)
        keep[1:] = area >= MIN_AREA
        roof = keep[lab]
        tr = Affine(1, 0, 0, 0, -1, H)
        polys = []
        for geom, val in rasterio.features.shapes(roof.astype(np.uint8), mask=roof, transform=tr, connectivity=4):
            p = shape(geom).buffer(0)
            if p.is_empty or p.area < MIN_AREA:
                continue
            for q in (p.geoms if isinstance(p, MultiPolygon) else [p]):
                if q.area < MIN_AREA:
                    continue
                rect = q.minimum_rotated_rectangle
                if q.area < 700 and q.area / max(rect.area, 1) > 0.6:
                    # a house: its bounding rectangle, shrunk to the area of the roof patch
                    k = math.sqrt(q.area / rect.area)
                    out = scale(rect, xfact=k, yfact=k, origin="centroid")
                else:
                    out = q.buffer(1.2, join_style=2).buffer(-1.2, join_style=2).simplify(1.0, preserve_topology=True)
                    if out.is_empty or not out.is_valid:
                        out = q.simplify(1.0)
                if isinstance(out, MultiPolygon):
                    out = max(out.geoms, key=lambda a: a.area)
                if out.area >= MIN_AREA:
                    polys.append(out)
        return polys


    def nsi_points():
        f = json.load(open(os.path.join(RAW, "nsi.json")))["features"]
        lon = np.array([p["properties"]["x"] for p in f]); lat = np.array([p["properties"]["y"] for p in f])
        x, y = to_utm(lon, lat)
        return [dict(p["properties"], lx=float(a - X0), ly=float(b - Y0)) for p, a, b in zip(f, x, y)]


    def archetype(occ, found, stories):
        o = occ.split("-")[0]
        if o == "RES1":
            if stories >= 2:
                return ("RES.SF.2.BASEMENT", "direct") if found == "B" else ("RES.SF.2.SLAB", "direct")
            return {"S": ("RES.SF.1.SLAB", "direct"), "C": ("RES.SF.1.CRAWL", "direct"),
                    "B": ("RES.SF.2.BASEMENT", "proxy"), "P": ("RES.SF.1.ELEV_ENCL", "direct"),
                    "I": ("RES.SF.1.ELEV_ENCL", "direct"), "W": ("RES.SF.1.ELEV_ENCL", "proxy")}.get(found, ("RES.SF.1.SLAB", "proxy"))
        if o == "RES2":
            return ("RES.SF.MH.UNK", "direct")
        if o in ("RES3A", "RES3B"):
            return ("RES.MF2_4.2.UNK", "direct" if o == "RES3A" else "proxy")
        if o.startswith("RES3") or o.startswith("RES"):
            return ("RES.MF2_4.2.UNK", "proxy")
        if o in ("COM1", "COM2", "COM4", "COM8"):
            return ("COM.MIXED.1.UNK", "direct" if o in ("COM1", "COM8") else "proxy")
        return ("COM.MIXED.1.UNK", "proxy")


    CLASS_NAMES = ["Residential, low-rise", "Residential, mid/high-rise", "Commercial and office",
                   "Industrial and utility", "Institutional", "Garage or shed"]


    def classify(nsi_occ, height, area):
        if nsi_occ:
            o = nsi_occ.split("-")[0]
            if o.startswith("COM"):
                return 2
            if o.startswith(("IND", "AGR")):
                return 3
            if o.startswith(("EDU", "REL", "GOV")):
                return 4
            return 1 if height > 14 else 0
        return 5 if area < 60 else (1 if height > 14 else 0)


    def main():
        t = np.load(os.path.join(PROC, "terrain.npz"))
        dem1, sea1, ndvi1, ndsm1 = t["dem1"], t["sea1"], t["ndvi1"], t["ndsm1"]
        surf = np.load(os.path.join(PROC, "surface.npz"))
        rows, cols = dem1.shape
        naip = np.load(os.path.join(RAW, "naip_1m.npy"), mmap_mode="r")

        print("building outlines from the lidar surface ...")
        polys = building_outlines(ndsm1, surf["multi"], ndvi1, sea1, surf["count"])
        print(f"  outlines: {len(polys):,}")

        lab = Image.new("I", (cols, rows), 0)
        dr = ImageDraw.Draw(lab)
        cover = Image.new("L", (cols * 2, rows * 2), 0)
        dc = ImageDraw.Draw(cover)
        for k, p in enumerate(polys, start=1):
            ext = [(x, H - y) for x, y in p.exterior.coords]
            dr.polygon(ext, fill=k)
            dc.polygon([(2 * x, 2 * y) for x, y in ext], fill=255)
        lab = np.array(lab, np.int64)
        cov2 = np.array(cover, np.float32).reshape(rows // 2, 4, cols // 2, 4).mean(axis=(1, 3))
        idx = np.arange(1, len(polys) + 1)
        flat = lab.ravel()
        order = np.argsort(flat, kind="stable")
        sorted_lab = flat[order]
        starts = np.searchsorted(sorted_lab, idx); ends = np.searchsorted(sorted_lab, idx, side="right")

        nsi = nsi_points()
        tree_idx = STRtree(polys)
        owner = defaultdict(list)
        unmatched = 0
        for s in nsi:
            pt = Point(s["lx"], s["ly"])
            hits = tree_idx.query(pt, predicate="within")
            if len(hits):
                owner[int(hits[0])].append(s)
            else:
                near = tree_idx.query_nearest(pt, max_distance=15)
                if len(near):
                    owner[int(near[0])].append(s)
                else:
                    unmatched += 1
        print(f"  NSI structures matched to a 2017 outline: {sum(len(v) for v in owner.values()):,} of {len(nsi):,} ({unmatched} have no 2017 building within 15 m)")

        dist_sea = ndimage.distance_transform_edt(~sea1)
        out = []
        for k, p in enumerate(polys):
            cells = order[starts[k]:ends[k]]
            rr, cc = np.divmod(cells, cols)
            if len(cells) >= 3:
                h = float(np.percentile(ndsm1[rr, cc], 90)); ground = float(np.percentile(dem1[rr, cc], 10))
            else:
                c = p.representative_point()
                r0, c0 = min(max(int(H - c.y), 0), rows - 1), min(max(int(c.x), 0), cols - 1)
                h = float(ndsm1[r0, c0]); ground = float(dem1[r0, c0])
            h = float(np.clip(h, 2.5, 60))
            inner = p.buffer(-1.0)
            roof = (150, 150, 150)
            if not inner.is_empty:
                minx, miny, maxx, maxy = inner.bounds
                c0, c1 = int(max(minx, 0)), int(min(maxx, cols - 1))
                r0, r1 = int(max(H - maxy, 0)), int(min(H - miny, rows - 1))
                if c1 > c0 and r1 > r0:
                    patch = np.asarray(naip[r0:r1 + 1, c0:c1 + 1, :3], np.float32)
                    roof = tuple(int(v) for v in np.median(patch.reshape(-1, 3), axis=0))
            a = {}
            nsi_list = owner.get(k, [])
            if nsi_list:
                main_s = max(nsi_list, key=lambda s: s.get("val_struct") or 0)
                arch, how = archetype(main_s.get("occtype", "RES1-1SNB"), main_s.get("found_type", "S"), int(main_s.get("num_story") or 1))
                a = {"occ": main_s.get("occtype"), "arch": arch, "map": how, "found": main_s.get("found_type"),
                     "ffh": round(float(main_s.get("found_ht") or 0) * FT, 2), "stories": int(main_s.get("num_story") or 0),
                     "vs": round(sum(float(s.get("val_struct") or 0) for s in nsi_list)),
                     "vc": round(sum(float(s.get("val_cont") or 0) for s in nsi_list)),
                     "units": int(sum(int(s.get("resunits") or 0) for s in nsi_list)),
                     "pn": int(sum(int(s.get("pop2amu65") or 0) + int(s.get("pop2amo65") or 0) for s in nsi_list)),
                     "pd": int(sum(int(s.get("pop2pmu65") or 0) + int(s.get("pop2pmo65") or 0) for s in nsi_list)),
                     "yr": int(main_s.get("med_yr_blt") or 0), "n": len(nsi_list)}
            gs = p.simplify(0.25, preserve_topology=True)
            rings = [[list(np.round(np.array(gs.exterior.coords)[:-1], 1).ravel())]]
            out.append({"id": k + 1, "rings": rings, "g": round(ground, 2), "h": round(h, 1), "src": "lidar",
                        "roof": "%02x%02x%02x" % roof, "cls": classify(a.get("occ"), h, p.area), "name": "",
                        "cx": round(p.centroid.x, 1), "cy": round(p.centroid.y, 1), "a": a, "area": round(p.area, 1),
                        "side": "front" if dist_sea[min(max(int(H - p.centroid.y), 0), rows - 1), min(max(int(p.centroid.x), 0), cols - 1)] <= FRONT_M else "inland"})

        # ---------------- trees from lidar canopy, near the town only (the forest behind it stays as imagery)
        print("trees ...")
        bmask = lab > 0
        town = ndimage.distance_transform_edt(~bmask) <= 180
        veg = (ndvi1 > 0.25) & ~bmask & ~sea1
        chm = np.where(veg, ndsm1, 0).astype(np.float32)
        chm_s = ndimage.gaussian_filter(chm, 1.0)
        peaks = (chm_s == ndimage.maximum_filter(chm_s, size=9)) & (chm_s > 4.0) & veg & town
        pr, pc = np.nonzero(peaks)
        if len(pr) > MAX_TREES:                                   # keep the tallest
            sel = np.argsort(-chm_s[pr, pc])[:MAX_TREES]
            pr, pc = pr[sel], pc[sel]
        trees = []
        for r, c in zip(pr, pc):
            hgt = float(chm[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2].max())
            rad = []
            for ang in np.linspace(0, 2 * np.pi, 8, endpoint=False):
                d = 1
                while d < 9:
                    rr_, cc_ = int(r + math.sin(ang) * d), int(c + math.cos(ang) * d)
                    if rr_ < 0 or cc_ < 0 or rr_ >= rows or cc_ >= cols or chm[rr_, cc_] < 0.45 * hgt:
                        break
                    d += 1
                rad.append(d)
            radius = float(np.clip(np.median(rad), 1.5, 7.0))
            patch = np.asarray(naip[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2, :3], np.float32).reshape(-1, 3)
            col = np.median(patch, axis=0) if len(patch) else np.array([70, 90, 60])
            trees.append([round(c + 0.5, 1), round(H - r - 0.5, 1), round(float(dem1[r, c]), 2), round(hgt, 1), round(radius, 1),
                          int(col[0]), int(col[1]), int(col[2])])
        print(f"  trees: {len(trees):,}")

        # ---------------- ambient occlusion at 2 m
        print("ambient occlusion ...")
        hmap = np.zeros(len(polys) + 1, np.float32); hmap[1:] = [b["h"] for b in out]
        gmap = np.zeros(len(polys) + 1, np.float32); gmap[1:] = [b["g"] for b in out]
        surf1 = np.where(lab > 0, gmap[lab] + hmap[lab], dem1)
        surf1 = np.maximum(surf1, np.where(veg, dem1 + 0.6 * chm, -1e9))
        surf2 = surf1.reshape(rows // 2, 2, cols // 2, 2).max(axis=(1, 3)).astype(np.float32)
        ao8 = (np.clip(ambient_occlusion(surf2, 2.0, 16, 12, 2.5), 0, 1) * 255).astype(np.uint8)

        def gz(name, a):
            with gzip.open(os.path.join(WEB, name), "wb", compresslevel=9) as fh:
                fh.write(np.ascontiguousarray(a[::-1]).astype(np.uint8).tobytes())
            return os.path.getsize(os.path.join(WEB, name))

        Image.fromarray(ao8, "L").save(os.path.join(WEB, "ao_2m.webp"), quality=86, method=6)   # row 0 = north (image)
        sizes = {"ao_2m.webp": os.path.getsize(os.path.join(WEB, "ao_2m.webp")),
                 "bldg_2m.bin.gz": gz("bldg_2m.bin.gz", np.clip(cov2, 0, 255).astype(np.uint8))}

        keys = ["id", "g", "h", "src", "roof", "cls", "name", "cx", "cy", "area", "side"]
        bj = {"count": len(out), "class_names": CLASS_NAMES, "origin": [X0, Y0], "columns": keys,
              "rows": [[b[k] for k in keys] for b in out], "rings": [b["rings"] for b in out],
              "attrs": [b["a"] for b in out], "parts": [], "has_parts": []}
        json.dump(bj, open(os.path.join(WEB, "buildings.json"), "w"), separators=(",", ":"))
        json.dump({"columns": ["x", "y", "z", "h", "r", "R", "G", "B"], "rows": trees},
                  open(os.path.join(WEB, "trees.json"), "w"), separators=(",", ":"))
        json.dump({"columns": ["x", "y", "z", "heading", "R", "G", "B", "type"], "rows": []},
                  open(os.path.join(WEB, "cars.json"), "w"), separators=(",", ":"))
        for f in ("buildings.json", "trees.json", "cars.json"):
            sizes[f] = os.path.getsize(os.path.join(WEB, f))
        q = {"buildings": len(out), "with_nsi": sum(1 for b in out if b["a"]), "height_sources": {"lidar": len(out)},
             "nsi_points": len(nsi), "nsi_unmatched": unmatched,
             "parts": 0, "trees": len(trees), "cars": 0, "files": sizes,
             "nsi_value_struct_total": sum(b["a"].get("vs", 0) for b in out if b["a"]),
             "nsi_value_contents_total": sum(b["a"].get("vc", 0) for b in out if b["a"]),
             "residents_night": sum(b["a"].get("pn", 0) for b in out if b["a"]),
             "belts": {"front_m": FRONT_M, "front": sum(1 for b in out if b["side"] == "front"), "inland": sum(1 for b in out if b["side"] == "inland")},
             "archetypes": {k: sum(1 for b in out if b["a"].get("arch") == k) for k in sorted({b["a"].get("arch") for b in out if b["a"]})}}
        json.dump(q, open(os.path.join(PROC, "city_meta.json"), "w"), indent=1)
        print(json.dumps(q, indent=1))

    main()

def step_events():
    """Event, validation and vulnerability data for the browser -> web/data/events.json

      - gauge: the water level that drives the sea boundary for Hurricane Michael.
        10 October 2018, 12:00 UTC to 11 October 00:00 UTC, m NAVD88, every minute:
          * while the USGS storm-tide sensor FLBAY03283 (Mexico Beach pier) was
            recording (above its floor of 7.0 ft; on the way down, until the record
            comes within 0.3 ft of that floor): its low-pass filtered record, traced from
            figure 6 of the NHC Tropical Cyclone Report;
          * before that: NOAA 8728690 Apalachicola (the nearest gauge on the same
            side of the track), joined over 15 minutes;
          * after it: a fall over one hour to NOAA 8729108 Panama City (the nearest
            gauge, behind the storm by then), then that record.
        predicted: NOAA tide prediction at Panama City.
      - hwm: the surveyed marks with published coordinates inside the domain: the USGS marks of
        Open-File Report 2019-1059, table 2, and the marks measured by Kennedy and others (2020), table 1
        (both read from the reports by the reports step)
      - NOAA Atlas 14 precipitation frequency estimates at Mexico Beach (mm)
      - FEMA effective base flood elevations inside the domain
      - NOAA 2022 sea level rise projections at Apalachicola
      - FloodVuln Global damage tables (mean, P10, P50, P90 damage ratio against
        depth above the first floor) for every archetype, Florida calibration
    """
    from scipy.special import betaincinv, expit


    DURATIONS = ["5-min", "10-min", "15-min", "30-min", "60-min", "2-hr", "3-hr", "6-hr", "12-hr", "24-hr",
                 "2-day", "3-day", "4-day", "7-day", "10-day", "20-day", "30-day", "45-day", "60-day"]
    RETURN_PERIODS = [1, 2, 5, 10, 25, 50, 100, 200, 500, 1000]
    T0 = dt.datetime(2018, 10, 10, 12, tzinfo=dt.timezone.utc)
    FT = 0.3048


    def noaa(st):
        d = json.load(open(os.path.join(RAW, "noaa_michael.json")))[st]
        def series(rows):
            t, v = [], []
            for r in rows:
                if r.get("v") in (None, ""):
                    continue
                ts = dt.datetime.strptime(r["t"], "%Y-%m-%d %H:%M").replace(tzinfo=dt.timezone.utc)
                t.append((ts - T0).total_seconds() / 60); v.append(float(r["v"]))
            return np.array(t), np.array(v)
        return series(d["observed"]["data"]), series(d["predicted"]["predictions"])


    def gauge():
        s = json.load(open(os.path.join(RAW, "sensor_flbay03283.json")))
        st = np.array(s["t_min"]) - 12 * 60          # minutes after T0
        sz = np.array(s["ft"]) * FT
        (at, az), _ = noaa("8728690")
        (pt, pz), (qt, qz) = noaa("8729108")
        t = np.arange(0, 12 * 60 + 1, 1.0)
        A = np.interp(t, at, az); P = np.interp(t, pt, pz); S = np.interp(t, st, sz)
        ta, tb = st[0], st[-1]
        z = np.where(t < ta - 15, A, np.nan)
        m = (t >= ta - 15) & (t < ta)
        z[m] = np.interp(t[m], [ta - 15, ta], [np.interp(ta - 15, at, az), sz[0]])
        m = (t >= ta) & (t <= tb)
        z[m] = S[m]
        m = (t > tb) & (t <= tb + 60)
        z[m] = np.interp(t[m], [tb, tb + 60], [sz[-1], np.interp(tb + 60, pt, pz)])
        m = t > tb + 60
        z[m] = P[m]
        k = int(np.argmax(z))
        src = np.where(t < ta - 15, 0, np.where(t <= tb, 1, 2))
        return {"station": "USGS storm-tide sensor FLBAY03283, Mexico Beach pier", "datum": "NAVD88", "units": "m", "t0": T0.isoformat(),
                "observed": {"t_min": [int(v) for v in t], "z": [round(float(v), 3) for v in z]},
                "predicted": {"t_min": [int(v) for v in t], "z": [round(float(v), 3) for v in np.interp(t, qt, qz)]},
                "peak": {"t_min": int(t[k]), "z": round(float(z[k]), 3), "time": (T0 + dt.timedelta(minutes=float(t[k]))).isoformat()},
                "sensor_window_min": [round(float(ta), 1), round(float(tb), 1)],
                "sensor": {"site": s["site"], "peak_ft": s["peak"]["ft"], "unfiltered_peak_ft": s["unfiltered_peak_ft"], "floor_ft": s["floor_ft"], "tail_ft": s["tail_ft"],
                           "source": s["source"], "figure": s["figure"]},
                "joined": {"before": "NOAA 8728690 Apalachicola, observed", "after": "NOAA 8729108 Panama City, observed", "tide": "NOAA 8729108 Panama City, predicted"}}


    def hwms(g):
        """Marks with published coordinates that fall inside the model area (20 m in from its edge)."""
        M = json.load(open(os.path.join(RAW, "marks.json")))
        out = []

        def add(lat, lon, **row):
            x, y = to_utm(lon, lat)
            if g["x0"] + 20 <= x <= g["x1"] - 20 and g["y0"] + 20 <= y <= g["y1"] - 20:
                out.append({"x": round(x - g["x0"], 1), "y": round(y - g["y0"], 1), "lat": lat, "lon": lon, **row})

        for m in M["ofr"]:
            add(m["lat"], m["lon"], id=int(m["site"][-5:]), set="usgs", elev_m=round(m["ft"] * FT, 3), elev_ft=m["ft"],
                quality=f"Surveyed, +/- {m['uncertainty_ft']:.2f} ft", type="High-water mark", county="Bay County",
                site=f"USGS site {m['site']}, Mexico Beach")
        for m in M["kennedy"]:
            add(m["lat"], m["lon"], id=f"K{m['row']:02d}", set="kennedy", elev_m=m["m"], elev_ft=round(m["m"] / FT, 2),
                quality="Field survey", type=m["what"][0].upper() + m["what"][1:].lower(), county="Bay County",
                site=f"Kennedy and others (2020), table 1, row {m['row']}")
        return out


    def atlas14():
        raw = json.load(open(os.path.join(RAW, "atlas14.json")))["raw"]
        def grab(name):
            m = re.search(name + r"\s*=\s*(\[\[.*?\]\]);", raw, re.S)
            return [[float(v) for v in row] for row in json.loads(m.group(1).replace("'", '"'))]
        return {"location": "Mexico Beach, FL (29.948 N, 85.418 W)", "units": "mm", "series": "partial duration",
                "durations": DURATIONS, "return_periods_yr": RETURN_PERIODS,
                "depth": grab("quantiles"), "upper90": grab("upper"), "lower90": grab("lower")}


    def sea_level_rise():
        p = os.path.join(RAW, "noaa_slr_8728690.json")
        if not os.path.exists(p):
            return None
        rows = json.load(open(p))
        rows = rows.get("SlrProjections", rows)
        out = {}
        for r in rows:
            if r["projectionYear"] in (2050, 2100):
                out.setdefault(r["scenario"], {})[str(r["projectionYear"])] = round(r["projectionRsl"] / 100, 2)
        return {"station": "NOAA 8728690 Apalachicola", "report": "NOAA 2022 sea level rise technical report", "baseline_year": 2000, "units": "m", "scenarios": out}


    # ---- FloodVuln Global damage tables (port of the fitted ZOIB model) ----
    def fv_tables():
        m = json.load(open(FV_MODEL))
        knots, width, th = np.array(m["knots"]), m["width"], np.array(m["theta"])
        NK = len(knots); PB = NK + 1
        sp = lambda x: np.where(x > 30, x, np.log1p(np.exp(np.minimum(x, 30))))  # noqa: E731
        depths = np.round(np.arange(-1.5, 5.0001, 0.05), 2)

        def dist(d, off):
            B = expit((d[:, None] - knots[None, :]) / width)
            s0 = (B * sp(th[1:1 + NK])).sum(1); s1 = (B * sp(th[PB + 1:PB + 1 + NK])).sum(1)
            sm = (B * sp(th[2 * PB + 1:2 * PB + 1 + NK])).sum(1)
            dc = np.clip(d, -2, 8)
            p0 = np.clip(expit(th[0] - s0 + off[0]), 1e-6, 1 - 1e-6)
            p1c = np.clip(expit(th[PB] + s1 + off[1]), 1e-6, 1 - 1e-6)
            mu = np.clip(expit(th[2 * PB] + sm + off[2]), 1e-4, 1 - 1e-4)
            phi = np.clip(np.exp(th[3 * PB] + th[3 * PB + 1] * dc + off[3]), 0.6, 400)
            p1 = (1 - p0) * p1c; rest = (1 - p0) * (1 - p1c)
            a, b = mu * phi, (1 - mu) * phi
            def q(p):
                inner = np.clip((p - p0) / rest, 1e-9, 1 - 1e-9)
                v = betaincinv(a, b, inner)
                return np.where(p <= p0, 0.0, np.where(p >= 1 - p1, 1.0, v))
            mean = p1 + rest * mu
            return mean, q(0.1), q(0.5), q(0.9)

        tables = {}
        for A in m["archetypes"]:
            off = np.array(A["offsets"], float)
            lo = m["locals"].get(f"{A['key']}@FL")
            if lo:
                off = off + np.array(lo["offsets"], float)
            mean, p10, p50, p90 = dist(depths, off)
            tables[f"{A['key']}@FL"] = {"n_local": lo["n"] if lo else 0,
                                        "mean": np.round(mean, 4).tolist(), "p10": np.round(p10, 4).tolist(),
                                        "p50": np.round(p50, 4).tolist(), "p90": np.round(p90, 4).tolist()}
        return {"model": "FloodVuln Global", "model_version": m["model_version"], "claims": m["meta"].get("n_global"),
                "depth_m": depths.tolist(), "depth_reference": "water surface minus first-floor elevation",
                "archetypes": {A["key"]: A["label"] for A in m["archetypes"]}, "tables": tables}


    def main():
        g = grid()
        tm = json.load(open(os.path.join(PROC, "terrain_meta.json")))
        ev = {"gauge": gauge(), "hwm": hwms(g), "atlas14": atlas14(), "sea_level_rise": sea_level_rise(),
              "fema_bfe_ft": tm.get("fema_bfe_ft", {}), "vulnerability": fv_tables()}
        json.dump(ev, open(os.path.join(WEB, "events.json"), "w"), separators=(",", ":"))
        b = ev["gauge"]
        print("boundary peak", b["peak"], "| points", len(b["observed"]["z"]), "| sensor window (min after 12:00 UTC)", b["sensor_window_min"])
        z = b["observed"]["z"]
        print("   every 30 min from 12:00 UTC:", [z[i] for i in range(0, len(z), 15)])
        print("HWMs in domain:", [(h["id"], h["elev_m"], h["x"], h["y"]) for h in ev["hwm"]])
        a = ev["atlas14"]; print("Atlas14 60-min (mm):", dict(zip(a["return_periods_yr"], a["depth"][4])), "| 6-hr 10-yr:", a["depth"][7][3])
        print("SLR", ev["sea_level_rise"])
        t = ev["vulnerability"]["tables"]
        i1 = ev["vulnerability"]["depth_m"].index(1.0)
        print("FloodVuln mean DR at 1 m above first floor:", {k: v["mean"][i1] for k, v in t.items()})
        print("events.json", os.path.getsize(os.path.join(WEB, "events.json")) // 1024, "KB")

    main()

def step_meta():
    """Write web/data/meta.json: grid, coordinate transforms, labels, the dune line, sources.
    """
    from scipy import ndimage


    SETBACK = float(os.environ.get("ST_DUNE_SETBACK", 55))     # metres from the water's edge
    GATE_Z = 0.9                                               # the line crosses a watercourse where the ground is below this


    def fit(src_a, src_b, dst):
        """Least-squares quadratic dst = f(a, b)."""
        A = np.stack([np.ones_like(src_a), src_a, src_b, src_a * src_a, src_a * src_b, src_b * src_b], 1)
        c, *_ = np.linalg.lstsq(A, dst, rcond=None)
        err = np.abs(A @ c - dst).max()
        return c.tolist(), float(err)


    def dune_line(g):
        """A line parallel to the shore, SETBACK metres behind the water's edge, from one end of
        the model area to the other. Where it crosses a watercourse (the canal mouth, an outfall)
        the piece is a gate; the rest is the dune."""
        t = np.load(os.path.join(PROC, "terrain.npz"))
        sea, dem = t["sea1"], t["dem1"]
        rows, cols = sea.shape
        dist = ndimage.distance_transform_edt(~sea)
        ys = np.full(cols, np.nan)
        for c in range(cols):
            col_sea = np.flatnonzero(sea[:, c])
            if not len(col_sea):
                continue
            shore = col_sea.min()                       # northernmost sea cell (row 0 = north)
            up = np.flatnonzero(dist[:shore, c] >= SETBACK)
            if len(up):
                ys[c] = rows - up.max() - 0.5           # first cell behind the setback, in metres north of the south edge
        ok = np.isfinite(ys)
        ys = np.interp(np.arange(cols), np.flatnonzero(ok), ys[ok])
        ys = ndimage.uniform_filter1d(ys, 81, mode="nearest")
        xs = np.arange(0, cols, 8.0)
        xs = np.r_[xs, cols - 0.5]
        pts = [(float(x), float(np.interp(x, np.arange(cols), ys))) for x in xs]
        zg = np.array([dem[int(min(max(rows - y, 0), rows - 1)), int(min(x, cols - 1))] for x, y in pts])
        low = ndimage.binary_dilation(zg < GATE_Z, iterations=2)
        segs, cur, kind = [], [pts[0]], bool(low[0])
        for k in range(1, len(pts)):
            if bool(low[k]) != kind:
                cur.append(pts[k])
                segs.append((kind, cur)); cur, kind = [pts[k]], bool(low[k])
            else:
                cur.append(pts[k])
        segs.append((kind, cur))
        rnd = lambda seg: [[round(x, 1), round(y, 1)] for x, y in seg]
        dune = [rnd(s) for k, s in segs if not k and len(s) > 1]
        gates = [rnd(s) for k, s in segs if k and len(s) > 1]
        length = lambda segs_: float(sum(np.hypot(np.diff([p[0] for p in s]), np.diff([p[1] for p in s])).sum() for s in segs_))
        return {"setback_m": SETBACK, "dune": dune, "gates": gates, "dune_length_m": round(length(dune)), "gate_length_m": round(length(gates)),
                "ground_m": {"median": round(float(np.median(zg)), 2), "p90": round(float(np.percentile(zg, 90)), 2), "max": round(float(zg.max()), 2)},
                "note": "Illustrative alignment: a line drawn parallel to the shore, not a surveyed or designed one."}


    def main():
        g = grid()
        lx, ly = np.meshgrid(np.linspace(0, g["width_m"], 25), np.linspace(0, g["height_m"], 25))
        lon, lat = to_lonlat(lx.ravel() + g["x0"], ly.ravel() + g["y0"])
        c_lon, e_lon = fit(lx.ravel(), ly.ravel(), np.asarray(lon))
        c_lat, e_lat = fit(lx.ravel(), ly.ravel(), np.asarray(lat))
        c_x, e_x = fit(np.asarray(lon), np.asarray(lat), lx.ravel())
        c_y, e_y = fit(np.asarray(lon), np.asarray(lat), ly.ravel())
        terrain = json.load(open(os.path.join(PROC, "terrain_meta.json")))
        city = json.load(open(os.path.join(PROC, "city_meta.json")))
        manifest = json.load(open(os.path.join(RAW, "manifest.json")))
        dem = json.load(open(os.path.join(RAW, "dem_1m.json")))
        naip = json.load(open(os.path.join(RAW, "naip_1m.json")))
        lidar = json.load(open(os.path.join(RAW, "lidar_2017.json")))
        sensor = json.load(open(os.path.join(RAW, "sensor_flbay03283.json")))
        marks = json.load(open(os.path.join(RAW, "marks.json")))
        line = dune_line(g)

        # labels: only features that can be read off the data itself
        b = json.load(open(os.path.join(WEB, "buildings.json")))
        cx = np.array([r[b["columns"].index("cx")] for r in b["rows"]]); cy = np.array([r[b["columns"].index("cy")] for r in b["rows"]])
        # buildings that stand between the line and the water: the dune does not protect them
        lp = sorted(p for seg in line["dune"] + line["gates"] for p in seg)
        line["buildings_seaward"] = int((cy < np.interp(cx, [p[0] for p in lp], [p[1] for p in lp])).sum())
        gate = max(line["gates"], key=len) if line["gates"] else None
        sx, sy = to_utm(sensor["lon"], sensor["lat"])
        pois = [{"name": "Mexico Beach", "x": round(float(np.median(cx)), 1), "y": round(float(np.median(cy)) + 160, 1), "kind": "place"},
                {"name": "Gulf of Mexico", "x": round(g["width_m"] * 0.36, 1), "y": round(g["height_m"] * 0.22, 1), "kind": "water"},
                {"name": "Tyndall Air Force Base", "x": 620.0, "y": round(g["height_m"] - 760.0, 1), "kind": "district"},
                {"name": "USGS storm-tide sensor", "x": round(sx - g["x0"], 1), "y": round(sy - g["y0"], 1), "kind": "landmark"}]
        if gate:
            mx, my = gate[len(gate) // 2]
            pois.append({"name": "Canal", "x": round(mx + 60, 1), "y": round(my + 170, 1), "kind": "water"})

        meta = {
            "name": "Mexico Beach, Florida",
            "grid": g, "dem_res": 2.0, "dem_cols": terrain["cols2"], "dem_rows": terrain["rows2"],
            "dem_encoding": terrain["dem_encoding"], "vertical_datum": "NAVD88 (m)", "crs": f"NAD83 / UTM zone 16N (EPSG:{EPSG})",
            "lonlat_from_local": {"lon": c_lon, "lat": c_lat, "max_err_deg": max(e_lon, e_lat)},
            "local_from_lonlat": {"x": c_x, "y": c_y, "max_err_m": max(e_x, e_y)},
            "pois": pois, "dune_line": line,
            "fema_bfe_ft": terrain.get("fema_bfe_ft", {}),
            "city": {k: city[k] for k in ("buildings", "with_nsi", "parts", "trees", "cars", "height_sources",
                                           "nsi_value_struct_total", "nsi_value_contents_total", "residents_night", "archetypes", "nsi_points", "nsi_unmatched", "belts")},
            "terrain": terrain["stats"],
            "sources": [
                {"name": "USGS 3DEP bare-earth elevation, 1 m lidar, flown May 2017 (FL_Lower_Choctawhatchee_2017)", "use": "Terrain before the storm",
                 "url": dem["source"], "retrieved": dem["retrieved"]},
                {"name": "USGS 3DEP lidar point cloud, flown May 2017 (FL_Lower_Choctawhatchee_2017)", "use": "Building outlines and heights, tree canopy, before the storm",
                 "url": "https://registry.opendata.aws/usgs-lidar/", "retrieved": lidar["retrieved"]},
                {"name": "USDA NAIP orthoimagery, 1 m, flown 24 October and 10 November 2017", "use": "Imagery, vegetation, before the storm",
                 "url": naip["source"], "retrieved": naip["retrieved"]},
                {"name": "USACE National Structure Inventory", "use": "Building values, occupancy, first-floor height, residents (current inventory, matched to the 2017 outlines)",
                 "url": "https://www.hec.usace.army.mil/confluence/nsi", "retrieved": manifest.get("nsi.json", {}).get("retrieved")},
                {"name": "USGS storm-tide sensor FLBAY03283, Mexico Beach pier", "use": "Hurricane Michael water level at the shore (traced from figure 6 of the NHC report)",
                 "url": sensor["source"], "retrieved": sensor["retrieved"]},
                {"name": "NOAA CO-OPS 8728690 Apalachicola and 8729108 Panama City", "use": "Water level before and after the sensor record, tide prediction",
                 "url": "https://tidesandcurrents.noaa.gov/stationhome.html?id=8729108", "retrieved": manifest.get("noaa_michael.json", {}).get("retrieved")},
                {"name": "USGS Open-File Report 2019-1059 (Byrne, 2019), table 2", "use": "High-water marks with positions, for validation",
                 "url": marks["sources"]["ofr"]["url"], "retrieved": marks["retrieved"]},
                {"name": "Kennedy and others (2020), Hurricane Michael in the area of Mexico Beach, Florida, J. Waterway, Port, Coastal, Ocean Eng. 146(5), table 1 (CC BY 4.0)",
                 "use": "High-water marks measured by the authors, for validation; the 15-minute mean of the gauge",
                 "url": "https://hdl.handle.net/10919/101110", "retrieved": marks["retrieved"]},
                {"name": "NHC Tropical Cyclone Report, Hurricane Michael (AL142018), table 3", "use": "High-water marks for the wave allowance, building damage counts",
                 "url": marks["sources"]["tcr"]["url"], "retrieved": marks["retrieved"]},
                {"name": "NOAA Atlas 14 precipitation frequency", "use": "Design rainfall", "url": "https://hdsc.nws.noaa.gov/pfds/",
                 "retrieved": manifest.get("atlas14.json", {}).get("retrieved")},
                {"name": "NOAA 2022 sea level rise projections, Apalachicola", "use": "Sea level rise markers", "url": "https://oceanservice.noaa.gov/hazards/sealevelrise/sealevelrise-tech-report.html",
                 "retrieved": manifest.get("noaa_slr_8728690.json", {}).get("retrieved")},
                {"name": "FEMA National Flood Hazard Layer", "use": "Effective flood zones", "url": "https://hazards.fema.gov/femaportal/wps/portal/NFHLWMS",
                 "retrieved": manifest.get("fema_zones.json", {}).get("retrieved")},
                {"name": "FloodVuln Global (Entanglix)", "use": "Building damage ratios, Florida calibration", "url": "", "retrieved": sensor["retrieved"]},
            ],
        }
        json.dump(meta, open(os.path.join(WEB, "meta.json"), "w"), indent=1)
        print("meta.json written; transform errors:", e_lon, e_lat, "deg;", e_x, e_y, "m")
        print("dune line:", {k: line[k] for k in ("setback_m", "dune_length_m", "gate_length_m", "ground_m")}, "dune pieces", len(line["dune"]), "gates", [(s[0], s[-1]) for s in line["gates"]])
        print("pois", pois)

    main()

def step_validation():
    """Validation summary for the web app (web/data/validation.json).

    Reads the runs written by tools/qa_stormtwin_surge.mjs --write <dir> (Hurricane Michael at 4 m with the
    sensor record alone and with the wave allowance, and the defence cases) and compares the peak water
    surface with every surveyed mark that has published coordinates inside the model area: the USGS marks
    of Open-File Report 2019-1059 and the marks measured by Kennedy and others (2020).

    The wave allowance is not fitted to any of those marks. It is the difference between the mean of the
    USGS marks that the National Hurricane Center report lists for Mexico Beach (table 3; positions printed
    to 0.01 degree only, so they cannot be placed on the grid) and the sensor's filtered peak. Sites that
    also appear among the marks with coordinates are left out of that mean.
    """
    from scipy import ndimage


    FT = 0.3048
    NEAR_M = 150          # a mark the water does not reach is reported with the model's highest water within this distance
    EDGE_M = 0.25         # a mark this close above the ground lies where the flood ended


    def stats(rows, key):
        d = np.array([r[key] - r["obs"] for r in rows if r[key] is not None])
        if not len(d):
            return {"n": 0, "bias": None, "mae": None, "rmse": None}
        return {"n": int(len(d)), "bias": round(float(d.mean()), 3), "mae": round(float(np.abs(d).mean()), 3), "rmse": round(float(np.sqrt((d ** 2).mean())), 3)}


    def kind(h, ground):
        """What a mark records.
        edge     the surveyed level is less than EDGE_M above the lidar ground at the mark: the water just reached
                 this place (wrack and debris lines, marks at floor level), so it tells where the flood ended
        inside   a mark inside a building or garage: the walls damp the waves, but the water in a building near
                 the shore still stands above the still water outside
        outside  scratches and impact marks on outside walls, an eyewitness depth: these include the wave crests
        usgs     a USGS mark; the report does not say what kind
        """
        if h["elev_m"] - ground < EDGE_M:
            return "edge"
        if h["set"] == "usgs":
            return "usgs"
        w = h["type"].lower()
        return "outside" if ("exterior" in w or "eyewitness" in w) else "inside"


    def main():
        runs_dir = RUNS
        R = json.load(open(os.path.join(runs_dir, "validation_runs.json")))
        ev = json.load(open(os.path.join(WEB, "events.json")))
        M = json.load(open(os.path.join(RAW, "marks.json")))
        sensor = json.load(open(os.path.join(RAW, "sensor_flbay03283.json")))
        tests = json.load(open(FLOODTWIN_VALIDATION))["tests"]
        t = np.load(os.path.join(PROC, "terrain.npz"))
        dem1, sea1 = t["dem1"], t["sea1"]
        nx, ny = R["grid"]["nx"], R["grid"]["ny"]
        dem4 = dem1.reshape(ny, 4, nx, 4).mean(axis=(1, 3))                 # row 0 = north
        from_gulf = ndimage.distance_transform_edt(~sea1)
        wse = {}
        for name in ("sensor", "allowance"):
            d = np.fromfile(os.path.join(runs_dir, f"depth_{name}.f32"), dtype="<f4").reshape(ny, nx)[::-1]
            wse[name] = np.where(d > 0.05, dem4 + d, np.nan)
        raw = {h["id"]: h["sim"] for h in R["runs"]["sensor"]["hwm"]}
        cor = {h["id"]: h["sim"] for h in R["runs"]["allowance"]["hwm"]}
        if set(raw) != {h["id"] for h in ev["hwm"]}:
            raise SystemExit("the runs were made with a different list of marks: run the QA tool again")

        def nearby(name, x, y):
            j, i = int(ny - y / 4), int(x / 4)
            k = NEAR_M // 4
            win = wse[name][max(j - k, 0):j + k + 1, max(i - k, 0):i + k + 1]
            return None if not np.isfinite(win).any() else round(float(np.nanmax(win)), 3)

        rows = []
        for h in ev["hwm"]:
            r0, c0 = int(dem1.shape[0] - h["y"]), int(h["x"])
            g = float(np.median(dem1[max(r0 - 2, 0):r0 + 3, max(c0 - 2, 0):c0 + 3]))      # ground in the 5 m around the mark
            row = {"id": h["id"], "set": h["set"], "kind": kind(h, g), "site": h["site"], "quality": h["quality"], "type": h["type"], "obs": h["elev_m"],
                   "ground": round(g, 2), "from_gulf_m": int(round(float(from_gulf[r0, c0]) / 10) * 10), "raw": raw[h["id"]], "corrected": cor[h["id"]], "role": "validation"}
            for key, name in (("raw", "sensor"), ("corrected", "allowance")):
                if row[key] is None:
                    row["nearby" if key == "corrected" else "nearby_raw"] = nearby(name, h["x"], h["y"])
            rows.append(row)
        rows.sort(key=lambda r: r["from_gulf_m"])

        # the allowance: NHC table 3 marks for Mexico Beach, less the sites that are among the marks with coordinates
        held = {m["site"] for m in M["ofr"]}
        used = [m for m in M["tcr"]["marks"] if m["site"] not in held]
        marks_m = [round(m["ft"] * FT, 3) for m in used]
        sensor_ft = M["tcr"]["sensor"]["storm_tide_ft"]
        allowance = round(float(np.mean(marks_m)) - sensor_ft * FT, 2)
        assert abs(allowance - R["allowance"]) < 0.006, (allowance, R["allowance"])

        groups = {"all": rows, "usgs": [r for r in rows if r["set"] == "usgs"], "kennedy": [r for r in rows if r["set"] == "kennedy"],
                  "edge": [r for r in rows if r["kind"] == "edge"], "inside": [r for r in rows if r["kind"] == "inside"],
                  "outside": [r for r in rows if r["kind"] == "outside"], "usgs_other": [r for r in rows if r["kind"] == "usgs"]}
        S = {k: {"n_marks": len(v), "raw": stats(v, "raw"), "corrected": stats(v, "corrected")} for k, v in groups.items()}
        keys = ("loss_usd", "loss_low_usd", "loss_high_usd", "bldg_wet", "bldg_aboveff", "residents", "book_n", "book_flooded", "book_loss_usd", "book_ltv80", "book_ltv100", "front", "inland")
        case = lambda c, when: {"peak_stage_m": c["peak_stage_m"], "flooded_km2_peak": c["flooded_km2_peak"], **{k: c[when][k] for k in keys}}
        a = R["runs"]["allowance"]
        out = {
            "event": "Hurricane Michael, 10 October 2018",
            "grid_m": R["grid"]["dx"],
            "sensor": {"site": sensor["site"], "filtered_peak_m": round(sensor_ft * FT, 2), "filtered_peak_ft": sensor_ft,
                       "unfiltered_peak_m": round(sensor["unfiltered_peak_ft"] * FT, 2), "peak_time": ev["gauge"]["peak"]["time"].replace("+00:00", "Z"),
                       "floor_m": round(sensor["floor_ft"] * FT, 2),
                       "mean_15min_peak_m": M["kennedy_gauge"]["surge_peak_m"], "mean_15min_source": "Kennedy and others (2020), 15-minute mean of the same gauge"},
            "offset_m": R["allowance"],
            "offset_note": "Mean of the USGS high-water marks listed for Mexico Beach in the NHC report (table 3), without the sites that are among the "
                           "marks with coordinates, less the sensor's filtered peak. The marks include the waves riding on the surge; the filtered record does not.",
            "offset_marks": [{"site": m["site"], "elev_ft": m["ft"], "elev_m": z} for m, z in zip(used, marks_m)],
            "offset_marks_mean_m": round(float(np.mean(marks_m)), 2),
            "offset_sites_left_out": sorted(m["site"] for m in M["tcr"]["marks"] if m["site"] in held),
            "hwm": rows,
            "stats": S,
            "sets": {"usgs": "USGS Open-File Report 2019-1059, table 2", "kennedy": "Kennedy and others (2020), table 1"},
            "edge_rule_m": EDGE_M,
            "cases": {k: case(v, "pin") for k, v in R["runs"].items()},
            "cases_time": "13:39 CDT, an hour after the peak at the shore: the moment the app pins a run",
            "end": {k: case(v, "end") for k, v in R["runs"].items()},
            "end_time": "16:00 CDT, when the water has stopped spreading",
            "crest_m": R["crest_m"],
            "flooded_area_km2_peak": a["flooded_km2_peak"],
            "flooded_area_km2_peak_raw": R["runs"]["sensor"]["flooded_km2_peak"],
            "observed": {"source": "NHC Tropical Cyclone Report AL142018", **M["tcr"]["damage"],
                         "note": "Buildings in the town reported damaged and destroyed, by wind, waves and surge together."},
            "steps": a["steps"],
            "series": [{"t": s[0], "stage": s[1], "area_km2": round(s[2] / 1e6, 3), "volume_hm3": round(s[3] / 1e6, 3)} for s in a["series"]],
            "tests": tests,
            "tests_note": "The solver is the one FloodTwin runs. These are its analytic tests; they do not depend on the place.",
        }
        json.dump(out, open(os.path.join(WEB, "validation.json"), "w"), indent=1)
        f = lambda v: "  dry" if v is None else f"{v:5.2f}"  # noqa: E731
        for r in rows:
            print(f"{str(r['id']):6s} {r['kind']:8s} {r['from_gulf_m']:4d} m  ground {r['ground']:5.2f}  obs {r['obs']:5.2f}  sensor {f(r['raw'])}  allowance {f(r['corrected'])}"
                  + (f"  ({r['corrected'] - r['obs']:+.2f})" if r["corrected"] is not None else f"  nearby {r.get('nearby')}"))
        print(json.dumps({"offset_m": out["offset_m"], "offset_marks": len(used), "left_out": out["offset_sites_left_out"], "stats": S}, indent=1))

    main()

PUBLISHED = ["meta.json", "events.json", "validation.json", "dem_2m.bin.gz", "land_2m.bin.gz", "bldg_2m.bin.gz", "fema_2m.bin.gz",
             "buildings.json", "trees.json", "cars.json", "ortho_1m.webp", "ao_2m.webp"]


def step_publish():
    """Copy the built files into the app's data folder."""
    os.makedirs(OUT, exist_ok=True)
    for f in PUBLISHED:
        src = os.path.join(WEB, f)
        if f == "validation.json" and not os.path.exists(src):
            # a first build: the app needs the file to start, and the validation step replaces it
            json.dump({"provisional": True}, open(os.path.join(OUT, f), "w"))
            print("   validation.json    provisional, until the runs and validation steps have run")
            continue
        shutil.copyfile(src, os.path.join(OUT, f))
        print(f"   {f:18s} {os.path.getsize(src) / 1024:8.0f} KB")


def step_runs():
    """Run the app in headless Chrome and save the runs the validation step reads: Hurricane Michael with the
    sensor record alone and with the wave allowance, and the defence cases."""
    subprocess.run(["node", str(ROOT / "tools" / "qa_stormtwin_surge.mjs"), "--write", RUNS], check=True, cwd=str(ROOT))


# step -> (function, the downloaded files that let the step be skipped)
STEPS = {
    "dem": (step_dem, ["dem_1m.npy", "dem_1m.json"]),
    "lidar": (step_lidar, ["lidar_2017.npz", "lidar_2017.json"]),
    "ortho": (step_ortho, ["naip_1m.npy", "naip_1m.json"]),
    "vectors": (step_vectors, ["nsi.json", "noaa_michael.json", "atlas14.json", "fema_zones.json"]),
    "reports": (step_reports, None), "sensor": (step_sensor, None), "surface": (step_surface, None), "terrain": (step_terrain, None),
    "city": (step_city, None), "events": (step_events, None), "meta": (step_meta, None), "publish": (step_publish, None),
    "runs": (step_runs, None), "validation": (step_validation, None),
}
ORDER = ["dem", "lidar", "ortho", "vectors", "reports", "sensor", "surface", "terrain", "city", "events", "meta", "publish", "runs", "validation", "publish"]


def main():
    ap = argparse.ArgumentParser(description="Build the data of the StormTwin surge module (Mexico Beach, Florida, before Hurricane Michael).")
    ap.add_argument("steps", nargs="*", help="steps to run, in the order given (default: all of them): " + " ".join(dict.fromkeys(ORDER)))
    ap.add_argument("--fresh", action="store_true", help="download again even when the file is already in the work folder")
    a = ap.parse_args()
    names = a.steps or ORDER
    unknown = [n for n in names if n not in STEPS]
    if unknown:
        ap.error("unknown step: " + ", ".join(unknown))
    for d in (RAW, PROC, WEB, RUNS):
        os.makedirs(d, exist_ok=True)
    for n in names:
        fn, keep = STEPS[n]
        if keep and not a.fresh and all(os.path.exists(os.path.join(RAW, f)) for f in keep):
            print(f"[{n}] already in the work folder, kept (--fresh downloads it again)", flush=True)
            continue
        print(f"[{n}]", flush=True)
        t0 = time.time()
        fn()
        print(f"[{n}] done in {time.time() - t0:.0f} s", flush=True)


if __name__ == "__main__":
    main()
