"""Build src/data/scale.json: how much data and computation sits behind each product.

Every figure is either

  computed    counted or summed by this script from the product's own data files and outputs, or
  documented  taken from the product's documentation, run logs or run metadata. The script reads the
              source text again on every build and drops the fact if the text no longer says so.

Nothing is estimated or rounded up. Only counts and totals leave this script: no coefficients, no
building-level records.

Inputs (override with environment variables; defaults are the four source projects checked out next to this one):
  ECI_FLOOD          the US residential flood product   (data/, logs/, docs/, config/, scripts/)
  ECI_FLOODTWIN      FloodTwin web folder                (data/*.json)
  HURRICANEVULN_DIR  HurricaneVuln project               (data/, reports/, web/bundle.json, hurricanevuln/)
  WILDFIREVULN_DIR   WildfireVuln project                (data/, reports/, web/bundle.json)

Usage:  python tools/build_scale_data.py [--skip-disk] [--only flood,floodtwin,hurricane,wildfire]

  --skip-disk   do not walk the flood input folders (takes a few minutes); the sizes from the existing
                scale.json are kept
  --only        rebuild some products and keep the others from the existing scale.json

The flood part needs duckdb, pyarrow, pandas, pyyaml and rasterio (the flood project's own environment).
"""
from __future__ import annotations

import argparse
import ast
import glob
import json
import os
import re
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
FLOOD = Path(os.environ.get("ECI_FLOOD", ROOT.parent / "flood-risk-atlas"))
FLOODTWIN = Path(os.environ.get("ECI_FLOODTWIN", ROOT.parent / "floodtwin" / "web"))
HURRICANE = Path(os.environ.get("HURRICANEVULN_DIR", ROOT.parent / "hurricanevuln"))
WILDFIRE = Path(os.environ.get("WILDFIREVULN_DIR", ROOT.parent / "wildfirevuln"))
DST = ROOT / "src" / "data" / "scale.json"

WARNINGS: list[str] = []

STATES = {
    "01": ("AL", "Alabama"), "04": ("AZ", "Arizona"), "05": ("AR", "Arkansas"), "06": ("CA", "California"),
    "08": ("CO", "Colorado"), "09": ("CT", "Connecticut"), "10": ("DE", "Delaware"), "11": ("DC", "District of Columbia"),
    "12": ("FL", "Florida"), "13": ("GA", "Georgia"), "16": ("ID", "Idaho"), "17": ("IL", "Illinois"),
    "18": ("IN", "Indiana"), "19": ("IA", "Iowa"), "20": ("KS", "Kansas"), "21": ("KY", "Kentucky"),
    "22": ("LA", "Louisiana"), "23": ("ME", "Maine"), "24": ("MD", "Maryland"), "25": ("MA", "Massachusetts"),
    "26": ("MI", "Michigan"), "27": ("MN", "Minnesota"), "28": ("MS", "Mississippi"), "29": ("MO", "Missouri"),
    "30": ("MT", "Montana"), "31": ("NE", "Nebraska"), "32": ("NV", "Nevada"), "33": ("NH", "New Hampshire"),
    "34": ("NJ", "New Jersey"), "35": ("NM", "New Mexico"), "36": ("NY", "New York"), "37": ("NC", "North Carolina"),
    "38": ("ND", "North Dakota"), "39": ("OH", "Ohio"), "40": ("OK", "Oklahoma"), "41": ("OR", "Oregon"),
    "42": ("PA", "Pennsylvania"), "44": ("RI", "Rhode Island"), "45": ("SC", "South Carolina"), "46": ("SD", "South Dakota"),
    "47": ("TN", "Tennessee"), "48": ("TX", "Texas"), "49": ("UT", "Utah"), "50": ("VT", "Vermont"),
    "51": ("VA", "Virginia"), "53": ("WA", "Washington"), "54": ("WV", "West Virginia"), "55": ("WI", "Wisconsin"),
    "56": ("WY", "Wyoming"),
}
OCC_LABELS = {"RES1": "Single-family homes", "RES2": "Manufactured homes", "RES3A": "Duplexes",
              "RES3B": "Multi-family, 3 to 4 units", "RES3C": "Multi-family, 5 to 9 units",
              "RES3D": "Multi-family, 10 to 19 units", "RES3E": "Multi-family, 20 to 49 units",
              "RES3F": "Multi-family, 50 or more units"}
INPUT_LABELS = {"ar6_slr": "IPCC AR6 sea-level projections", "atlas14": "NOAA Atlas 14 rainfall frequency",
                "atlas2": "NOAA Atlas 2 rainfall (Pacific Northwest)", "cckp": "CMIP6 change in extreme rainfall",
                "census": "Census blocks and ZIP code areas", "coast_rp": "COAST-RP storm tide",
                "coops": "NOAA tide-station datums", "ddf": "Depth-damage functions",
                "dem3dep_1as": "USGS 3DEP elevation", "gnatsgo": "USDA gNATSGO soils",
                "nfip": "FEMA NFIP claims and policies", "nhdplus": "NHDPlus river network",
                "nlcd": "Annual NLCD land cover", "nld": "USACE National Levee Database",
                "nsi": "USACE National Structure Inventory", "wbd": "USGS watershed boundaries"}
ARCHIVES = (".zip", ".7z", ".gz", ".tar")


# ------------------------------------------------------------------------------------------------ helpers
def warn(msg: str) -> None:
    WARNINGS.append(msg)
    print(f"  WARNING: {msg}", file=sys.stderr)


def P(p: Path | str) -> str:
    return str(p).replace("\\", "/")


def sql(q: str) -> list[tuple]:
    import duckdb
    return duckdb.execute(q).fetchall()


def pq_rows(pattern: Path | str) -> int:
    import pyarrow.parquet as pq
    return int(sum(pq.ParquetFile(f).metadata.num_rows for f in glob.glob(str(pattern))))


def pq_cols(path: Path | str) -> list[str]:
    import pyarrow.parquet as pq
    return list(pq.ParquetFile(str(path)).schema_arrow.names)


def num(x) -> int | float:
    """JSON number: an int where the value is whole, else a float with the precision it has."""
    x = float(x)
    return int(round(x)) if abs(x - round(x)) < 1e-9 else x


def fact(fid: str, value, unit: str, label: str, detail: str, source: str, kind: str = "computed",
         group: str = "", headline: bool = False) -> dict:
    out = {"id": fid, "value": num(value), "unit": unit, "label": label, "detail": detail, "source": source, "kind": kind}
    if group:
        out["group"] = group
    if headline:
        out["headline"] = True
    return out


def documented(base: Path, rel: str, pattern: str) -> re.Match | None:
    """Find ``pattern`` in a product document or log. Returns None (with a warning) when it is not there."""
    f = base / rel
    if not f.exists():
        warn(f"{rel}: file not found, the facts that rest on it are left out")
        return None
    m = re.search(pattern, f.read_text(encoding="utf-8", errors="replace"))
    if m is None:
        warn(f"{rel}: text matching {pattern!r} not found, the fact that rests on it is left out")
    return m


def tree_size(path: Path) -> tuple[int, int, int]:
    """(bytes, files, bytes in archive files) under ``path``."""
    total = files = arch = 0
    stack = [str(path)]
    while stack:
        with os.scandir(stack.pop()) as it:
            for e in it:
                if e.is_dir(follow_symlinks=False):
                    stack.append(e.path)
                elif e.is_file(follow_symlinks=False):
                    s = e.stat().st_size
                    total += s
                    files += 1
                    if e.name.lower().endswith(ARCHIVES):
                        arch += s
    return total, files, arch


def series(label: str, unit: str, source: str, rows: list[dict], kind: str = "computed", note: str = "") -> dict:
    out = {"label": label, "unit": unit, "source": source, "kind": kind, "rows": rows}
    if note:
        out["note"] = note
    return out


# -------------------------------------------------------------------------------------------------- flood
def flood(skip_disk: bool, previous: dict | None) -> dict:
    import yaml
    D, out = FLOOD / "data", FLOOD / "data" / "outputs"
    F: list[dict] = []
    S: dict[str, dict] = {}
    cfg = yaml.safe_load((FLOOD / "config" / "settings.yaml").read_text(encoding="utf-8"))
    rps = list(cfg["hazard"]["return_periods"])
    scen = list(cfg["scenarios"])
    perils = ["fluvial", "pluvial", "coastal"]

    # ---- coverage -------------------------------------------------------------------------------
    nat = pd.read_csv(out / "summary_national.csv")
    base = nat[(nat.peril == "combined") & (nat.scenario_id == "baseline") & (nat.defence_scenario == "fixed-crest")].iloc[0]
    n_bld = int(base.n_res_buildings)
    ex = P(D / "processed" / "exposure" / "state=*" / "residential.parquet")
    keep = "state_fips NOT IN ('02','15')"          # Alaska and Hawaii are in the inventory but not in the product
    (n_ex, n_cty, n_blk, n_bg, n_huc, n_zcta, n_state), = sql(
        f"""SELECT count(*), count(DISTINCT county_fips), count(DISTINCT cbfips), count(DISTINCT substr(cbfips,1,12)),
                   count(DISTINCT huc8), count(DISTINCT zcta), count(DISTINCT state_fips)
            FROM read_parquet('{ex}') WHERE {keep}""")
    if n_ex != n_bld:
        warn(f"exposure rows in the product states ({n_ex:,}) differ from the product total ({n_bld:,})")
    n_res_all = pq_rows(D / "processed" / "exposure" / "state=*" / "residential.parquet")
    nsi_files = glob.glob(str(D / "raw" / "nsi" / "*" / "*.parquet"))
    n_nsi = pq_rows(D / "raw" / "nsi" / "*" / "*.parquet")
    long_cols = "zip5, defence_scenario, scenario_id, peril, n_bldg_defended, n_bldg_flooded_100yr"
    lo = P(out / "zip_flood_risk_long.parquet")
    (n_long, n_zip), = sql(f"SELECT count(*), count(DISTINCT zip5) FROM read_parquet('{lo}')")
    (n_def, n_wet), = sql(f"""SELECT sum(n_bldg_defended), sum(n_bldg_flooded_100yr) FROM (SELECT {long_cols} FROM read_parquet('{lo}'))
                              WHERE peril='combined' AND scenario_id='baseline' AND defence_scenario='fixed-crest'""")
    n_defsc = sql(f"SELECT count(DISTINCT defence_scenario) FROM read_parquet('{lo}')")[0][0]

    src_nat, src_ex = "data/outputs/summary_national.csv", "data/processed/exposure/state=*/residential.parquet"
    F += [
        fact("buildings", n_bld, "buildings", "Residential buildings modelled",
             "Single-family, manufactured and multi-family structures in the 48 contiguous states and DC (USACE NSI 2026), "
             "each with its own flood depths and loss estimate.", src_nat, group="coverage", headline=True),
        fact("replacement_value_usd", round(base.value_total_usd), "US$", "Replacement value covered",
             "Full replacement cost of the structures and contents of those buildings, August 2025 prices.",
             src_nat, group="coverage", headline=True),
        fact("housing_units", base.n_housing_units, "housing units", "Housing units in those buildings",
             "Housing units recorded for the modelled buildings.", src_nat, group="coverage"),
        fact("zip_codes", n_zip, "ZIP codes", "ZIP codes with results",
             "2020 ZIP Code Tabulation Areas holding at least one modelled building.",
             "data/outputs/zip_flood_risk_long.parquet", group="coverage", headline=True),
        fact("counties", n_cty, "counties", "Counties covered",
             "Counties and county equivalents holding at least one modelled building.", src_ex, group="coverage"),
        fact("states", n_state, "states", "States covered", "The 48 contiguous states and the District of Columbia.",
             src_ex, group="coverage"),
        fact("census_blocks", n_blk, "census blocks", "Census blocks with buildings",
             "2020 census blocks holding at least one modelled building.", src_ex, group="coverage"),
        fact("watersheds", n_huc, "watersheds", "Watersheds modelled",
             "HUC-8 watersheds with hazard and loss results; each is one processing unit.", src_ex, group="coverage"),
        fact("structures_screened", n_nsi, "structure records", "Structure records screened",
             f"All records downloaded from the National Structure Inventory for {len(nsi_files):,} counties, "
             "before the residential filter.", "data/raw/nsi/*/*.parquet", group="coverage"),
        fact("homes_wet_100yr", n_wet, "buildings", "Homes wet in the 1-in-100-year flood",
             "Modelled buildings with a flood depth above zero at the 100-year return period, present climate, after defences.",
             "data/outputs/zip_flood_risk_long.parquet", group="outputs"),
        fact("buildings_defended", n_def, "buildings", "Homes behind flood defences",
             "Modelled buildings protected against river or coastal flooding by a levee, a FEMA levee zone or an implicit coastal defence.",
             "data/outputs/zip_flood_risk_long.parquet", group="defences"),
    ]

    ex_cols = pq_cols(sorted(glob.glob(str(D / "processed" / "exposure" / "state=*" / "residential.parquet")))[0])
    F.append(fact("attributes_per_building", len(ex_cols), "attributes", "Attributes per building",
                  "Columns of the building table: location, occupancy, foundation, storeys, size, values, ground elevation, FEMA zone, "
                  "base flood elevation, census block, ZIP code and watershed.", src_ex, group="coverage"))

    st = pd.read_csv(out / "summary_state.csv", dtype={"state_fips": str})
    st = st[(st.peril == "combined") & (st.scenario_id == "baseline") & (st.defence_scenario == "fixed-crest")]
    S["buildings_by_state"] = series(
        "Modelled residential buildings and replacement value by state", "buildings; US$", "data/outputs/summary_state.csv",
        [{"fips": r.state_fips, "abbr": STATES.get(r.state_fips, (r.state_fips, r.state_fips))[0],
          "name": STATES.get(r.state_fips, (r.state_fips, r.state_fips))[1], "buildings": int(r.n_res_buildings),
          "value_usd": num(round(r.value_total_usd))}
         for r in st.sort_values("n_res_buildings", ascending=False).itertuples()])
    occ = sql(f"SELECT occ_main, count(*) FROM read_parquet('{ex}') WHERE {keep} GROUP BY 1 ORDER BY 2 DESC")
    S["buildings_by_type"] = series("Modelled buildings by occupancy type", "buildings", src_ex,
                                    [{"code": c, "label": OCC_LABELS.get(c, c), "buildings": int(n)} for c, n in occ])

    # ---- rivers ---------------------------------------------------------------------------------
    nwm = D / "interim" / "nwm"
    n_reach = pq_rows(nwm / "flood_quantiles.parquet")
    wy_cols = [c for c in pq_cols(nwm / "nwm_v3_annual_max_wy.parquet") if c.startswith("wy")]
    (n_used, n_q100), = sql(f"SELECT max(n), count(*) FILTER (WHERE q100 > 0) FROM read_parquet('{P(nwm / 'flood_quantiles.parquet')}')")
    att = P(D / "interim" / "nhdplus" / "flowline_attributes.parquet")
    cal = P(D / "interim" / "hazard" / "fluvial" / "calib" / "*.parquet")
    (n_rating, km_rating), = sql(f"""SELECT count(*), sum(a.lengthkm) FROM (SELECT DISTINCT comid FROM read_parquet('{cal}')) c
                                     JOIN read_parquet('{att}') a ON a.comid = c.comid""")
    n_rating_all = sql(f"SELECT count(DISTINCT comid) FROM read_parquet('{cal}')")[0][0]
    n_fema = int(sql(f"SELECT count(DISTINCT comid) FROM read_parquet('{cal}') WHERE method IN ('fema_csi', 'fema_nosfha')")[0][0])
    n_src = pq_rows(D / "interim" / "hazard" / "fluvial" / "src" / "*.parquet")
    (n_flow, km_flow), = sql(f"SELECT count(*), sum(lengthkm) FROM read_parquet('{att}')")
    F += [
        fact("reaches_flood_frequency", n_reach, "river reaches", "River reaches with a flood-frequency curve",
             f"Reaches of the NOAA National Water Model with fitted log-Pearson III flood quantiles from {rps[0]} to {rps[-1]:,} years.",
             "data/interim/nwm/flood_quantiles.parquet", group="rivers", headline=True),
        fact("flow_record_years", n_used, "years", "Years of river flow behind each curve",
             f"Complete water years {cfg['hazard']['water_years'][0]} to {cfg['hazard']['water_years'][1]} used for the fit "
             f"(annual maxima were extracted for {len(wy_cols)} water years).", "data/interim/nwm/flood_quantiles.parquet", group="rivers"),
        fact("reaches_rating_curve", n_rating_all, "river reaches", "River reaches with a rating curve",
             "Reaches draining at least 50 km2 with a synthetic stage-discharge curve from the terrain and a calibrated conveyance.",
             "data/interim/hazard/fluvial/calib/*.parquet", group="rivers"),
        fact("river_km_modelled", round(km_rating, 1), "km", "Length of rivers modelled",
             f"Summed NHDPlus length of the {n_rating:,} rating-curve reaches found in the flowline table.",
             "data/interim/nhdplus/flowline_attributes.parquet", group="rivers"),
        fact("reaches_fema_calibrated", n_fema, "river reaches", "Reaches calibrated against FEMA flood zones",
             "Reaches whose 100-year stage was set from the buildings inside and outside the FEMA 100-year flood zone: fitted by critical "
             "success index, or set below the lowest building where none is in the zone. The other reaches use regional values.",
             "data/interim/hazard/fluvial/calib/*.parquet", group="rivers"),
        fact("rating_curve_points", n_src, "points", "Stage-discharge points computed",
             "Rows of the synthetic rating curves (stage, discharge, cross-section area, top width) over all watersheds.",
             "data/interim/hazard/fluvial/src/*.parquet", group="rivers"),
        fact("river_network_flowlines", n_flow, "flowlines", "Flowlines in the river network",
             f"NHDPlus V2.1 flowlines of the lower 48 states read for the network ({km_flow:,.0f} km).",
             "data/interim/nhdplus/flowline_attributes.parquet", group="rivers"),
    ]
    m = documented(FLOOD, "logs/02_nwm_annual_max.log", r"streamflow (\d+) hours x (\d+) reaches")
    if m:
        hours, reaches_log = int(m.group(1)), int(m.group(2))
        if reaches_log != n_reach:
            warn(f"NWM reaches in the log ({reaches_log:,}) differ from the quantile table ({n_reach:,})")
        F += [
            fact("hourly_flows_read", hours * n_reach, "hourly flow values", "Hourly river flows read",
                 f"{hours:,} hourly time steps (February 1979 to January 2023) for {n_reach:,} reaches of the NOAA National Water Model "
                 "v3.0 retrospective, streamed and reduced to annual maxima.", "logs/02_nwm_annual_max.log", "documented",
                 group="rivers", headline=True),
            fact("flow_time_steps", hours, "hourly time steps", "Hourly time steps of river flow",
                 "Length of the National Water Model v3.0 retrospective record that was streamed.",
                 "logs/02_nwm_annual_max.log", "documented", group="rivers"),
        ]

    # ---- terrain, land cover, soils, rainfall ------------------------------------------------------
    try:
        import rasterio
        tifs = sorted(glob.glob(str(D / "raw" / "dem3dep_1as" / "*.tif")))
        cells = 0
        for f in tifs:
            with rasterio.open(f) as ds:
                cells += ds.width * ds.height
        F += [fact("elevation_cells", cells, "cells", "Elevation cells",
                   f"Cells of the {len(tifs):,} USGS 3DEP one-arc-second tiles (about 30 m) as downloaded; neighbouring tiles overlap by a few cells.",
                   "data/raw/dem3dep_1as/*.tif", group="terrain", headline=True),
              fact("elevation_tiles", len(tifs), "tiles", "Elevation tiles", "USGS 3DEP one-degree tiles at one arc-second covering the contiguous US.",
                   "data/raw/dem3dep_1as/*.tif", group="terrain")]
        lc = glob.glob(str(D / "raw" / "nlcd" / "LndCov" / "*.tif"))
        if lc:
            with rasterio.open(lc[0]) as ds:
                F.append(fact("land_cover_cells", ds.width * ds.height, "cells", "Land-cover cells",
                              f"Cells of the Annual NLCD 2024 grid of the contiguous US at {ds.res[0]:.0f} m ({ds.width:,} x {ds.height:,}, "
                              "including cells outside the land area); read for land cover and for imperviousness.",
                              "data/raw/nlcd/LndCov/*.tif", group="terrain"))
    except ImportError:
        warn("rasterio not available: elevation and land-cover cell counts left out")
    fl = pd.read_csv(D / "interim" / "hazard" / "fluvial" / "_manifest.csv", dtype={"huc8": str})
    fl = fl[fl.status == "ok"].drop_duplicates("huc8", keep="last")
    F.append(fact("terrain_cells_processed", fl.cells.sum(), "cells", "Terrain cells processed for river flooding",
                  f"30 m cells in the {len(fl):,} watershed windows used for flow directions and height above drainage. "
                  "Windows are rectangles with a 1.5 km buffer, so neighbouring windows overlap.",
                  "data/interim/hazard/fluvial/_manifest.csv", group="terrain"))
    F.append(fact("soil_map_units", pq_rows(D / "raw" / "gnatsgo" / "muaggatt.parquet"), "soil map units", "Soil map units",
                  "USDA gNATSGO map units read for the hydrologic soil group.", "data/raw/gnatsgo/muaggatt.parquet", group="terrain"))
    atlas = [f for f in glob.glob(str(D / "raw" / "atlas14" / "*" / "*")) if os.path.isfile(f)]
    F.append(fact("rainfall_frequency_grids", len(atlas), "grids", "Rainfall-frequency grids",
                  f"NOAA Atlas 14 24-hour grids downloaded: {len(os.listdir(D / 'raw' / 'atlas14'))} regional volumes times the return periods.",
                  "data/raw/atlas14/*/*", group="terrain"))
    cckp = [f for f in glob.glob(str(D / "raw" / "cckp" / "*" / "*")) if os.path.isfile(f)]
    F.append(fact("climate_change_fields", len(cckp), "fields", "Climate-model change fields",
                  "CMIP6 ensemble fields of extreme 1-day and 5-day rainfall at 0.25 degrees (World Bank CCKP): climatologies and anomalies "
                  "by scenario, period and ensemble statistic.", "data/raw/cckp/*/*", group="climate"))

    # ---- rainfall simulations ------------------------------------------------------------------------
    pl = pd.read_csv(D / "interim" / "hazard" / "pluvial" / "_manifest.csv", dtype={"huc8": str})
    pl = pl[pl.status == "ok"].drop_duplicates("huc8", keep="last")
    pl_file = sorted(glob.glob(str(D / "interim" / "hazard" / "pluvial" / "buildings" / "*.parquet")))[0]
    n_storm = len([c for c in pq_cols(pl_file) if c.startswith("d_T")])
    n_sim, n_cells = len(pl) * n_storm, int(pl.cells.sum())
    src_pl = "data/interim/hazard/pluvial/_manifest.csv"
    fine = pl[pl.res_m == pl.res_m.min()]
    F += [
        fact("rain_simulations", n_sim, "simulations", "GPU rainfall simulations",
             f"{n_storm} design storms (2- to 1,000-year, plus 1.15 and 1.30 times the 1,000-year depth) for each of {len(pl):,} watersheds, "
             "solved with a 2D shallow-water model.", src_pl, group="simulation", headline=True),
        fact("rain_grid_cells", n_cells, "cells", "Grid cells in the rainfall simulations",
             f"Active cells of the {len(pl):,} watershed grids at their run resolution (30, 60 or 90 m).", src_pl, group="simulation"),
        fact("rain_cell_simulations", n_cells * n_storm, "cell simulations", "Cell simulations of rainfall flooding",
             f"Active grid cells times the {n_storm} design storms each one was simulated for.", src_pl, group="simulation", headline=True),
        fact("homes_at_30m", fine.buildings.sum(), "buildings", "Homes simulated on a 30 m grid",
             f"Buildings in the {len(fine):,} densest watersheds, where rainfall flooding runs at {fine.res_m.iloc[0]:.0f} m "
             f"({fine.buildings.sum() / pl.buildings.sum():.1%} of all modelled buildings); the others run at 60 or 90 m.",
             src_pl, group="simulation"),
        fact("rain_solver_hours", round(pl.gpu_s.sum() / 3600.0, 1), "hours", "Solver time for the rainfall simulations",
             "Sum of the solver time logged for each watershed's final run on one NVIDIA RTX 4090. Two runs shared the GPU, "
             "so the elapsed time was shorter.", src_pl, group="simulation"),
    ]
    S["rain_resolution"] = series(
        "Rainfall-flood simulations by grid resolution", "watersheds; buildings; cells", src_pl,
        [{"resolution_m": int(r), "watersheds": int(len(g)), "buildings": int(g.buildings.sum()), "cells": int(g.cells.sum())}
         for r, g in pl.groupby("res_m")])
    m = documented(FLOOD, "docs/methodology.md", r"24-hour storm plus 6 hours of drainage")
    if m:
        F.append(fact("rain_simulated_hours", n_sim * 30, "simulated hours", "Hours of flooding simulated",
                      f"{n_sim:,} simulations of 30 hours each: the 24-hour design storm plus 6 hours of drainage.",
                      "docs/methodology.md", "documented", group="simulation"))

    # ---- coast and defences ----------------------------------------------------------------------------
    co_files = glob.glob(str(D / "interim" / "hazard" / "coastal" / "buildings" / "*.parquet"))
    n_co = pq_rows(D / "interim" / "hazard" / "coastal" / "buildings" / "*.parquet")
    co_cols = [c for c in pq_cols(co_files[0]) if "_rp" in c]
    F += [
        fact("coastal_buildings", n_co, "buildings", "Buildings evaluated for storm tide",
             f"Buildings in the {len(co_files):,} coastal watersheds, each with a depth for {len(rps)} return periods in {len(scen)} scenario-years.",
             "data/interim/hazard/coastal/buildings/*.parquet", group="coast"),
        fact("coastal_depths", n_co * len(co_cols), "depth values", "Storm-tide depths at buildings",
             f"Coastal flood depths stored: buildings times {len(co_cols)} combinations of scenario-year and return period.",
             "data/interim/hazard/coastal/buildings/*.parquet", group="coast"),
        fact("tide_stations", pq_rows(D / "raw" / "coops" / "station_datums.parquet"), "stations", "Tide stations for datum conversion",
             "NOAA CO-OPS water-level stations with both mean sea level and NAVD88 published, used to convert storm-tide levels.",
             "data/raw/coops/station_datums.parquet", group="coast"),
    ]
    m = documented(FLOOD, "docs/methodology.md", r"10,000 years of synthetic tropical cyclones")
    if m:
        F.append(fact("synthetic_cyclone_years", 10000, "years", "Years of synthetic tropical cyclones behind the storm tide",
                      "The COAST-RP storm-tide levels used by the model come from a surge model driven by 10,000 years of synthetic "
                      "tropical cyclones (third-party dataset).", "docs/methodology.md", "documented", group="coast"))
    (n_sys, mi_sys), = sql(f"SELECT count(*), sum(lengthInMiles) FROM read_parquet('{P(D / 'raw' / 'nld' / 'systems.parquet')}')")
    (n_area, sqmi), = sql(f"SELECT count(*), sum(area_sqmi) FROM read_parquet('{P(D / 'raw' / 'nld' / 'leveed_areas.parquet')}')")
    F += [
        fact("levee_systems", n_sys, "levee systems", "Levee systems",
             f"Systems read from the USACE National Levee Database, {mi_sys:,.0f} miles of levee in total.",
             "data/raw/nld/systems.parquet", group="defences"),
        fact("leveed_areas", n_area, "leveed areas", "Leveed areas mapped",
             f"Leveed-area polygons used to assign a protection standard to buildings, {sqmi:,.0f} square miles in total.",
             "data/raw/nld/leveed_areas.parquet", group="defences"),
    ]

    # ---- losses and outputs -----------------------------------------------------------------------------
    rb = D / "processed" / "risk"
    rb_file = sorted(glob.glob(str(rb / "buildings" / "*.parquet")))[0]
    val_cols = [c for c in pq_cols(rb_file) if c.split("_")[0] in ("aal", "l100", "l1000", "d100")]
    n_rb = pq_rows(rb / "buildings" / "*.parquet")
    ad_files = sorted(glob.glob(str(rb / "buildings_adapt" / "*.parquet")))
    ad_cols = [c for c in pq_cols(ad_files[0]) if c.split("_")[0] in ("aal", "l100", "l1000", "d100")] if ad_files else []
    n_ad = pq_rows(rb / "buildings_adapt" / "*.parquet")
    if n_rb != n_bld:
        warn(f"building-level risk rows ({n_rb:,}) differ from the product total ({n_bld:,})")
    F += [
        fact("loss_evaluations", n_bld * len(perils) * len(scen) * len(rps), "loss evaluations", "Building-level loss evaluations",
             f"{n_bld:,} buildings x {len(perils)} perils x {len(scen)} scenario-years x {len(rps)} return periods. "
             "Not counted: the combined peril, the raised-defence variant and the calibration runs.",
             "config/settings.yaml; data/outputs/summary_national.csv", group="outputs", headline=True),
        fact("building_results_stored", n_rb * len(val_cols) + n_ad * len(ad_cols), "values", "Building-level results stored",
             f"{n_rb:,} buildings x {len(val_cols)} results (annual loss, 1-in-100 and 1-in-1,000 loss and 1-in-100 depth, by peril and scenario-year), "
             f"plus {n_ad:,} defended buildings x {len(ad_cols)} results for the raised-defence variant.",
             "data/processed/risk/buildings/*.parquet; data/processed/risk/buildings_adapt/*.parquet", group="outputs"),
        fact("product_rows", n_long, "rows", "Rows in the ZIP-level product",
             f"{n_zip:,} ZIP codes x {n_defsc} defence scenarios x {len(scen)} scenario-years x {len(perils) + 1} perils (three perils and the combined result).",
             "data/outputs/zip_flood_risk_long.parquet", group="outputs"),
        fact("exceedance_points", pq_rows(rb / "zcta_rp" / "*.parquet"), "points", "Loss-exceedance points behind the ZIP curves",
             "Losses summed by ZIP code, watershed, peril, scenario-year and return period, from which each ZIP code's loss-exceedance curve is built.",
             "data/processed/risk/zcta_rp/*.parquet", group="outputs"),
        fact("return_periods", len(rps), "return periods", "Return periods modelled",
             f"From 1-in-{rps[0]} to 1-in-{rps[-1]:,} years: {', '.join(str(r) for r in rps)}.", "config/settings.yaml", group="outputs"),
        fact("scenario_years", len(scen), "scenario-years", "Climate scenario-years",
             "Present climate, and SSP2-4.5 and SSP5-8.5 at 2030 and 2060; each future one with fixed and with raised defences.",
             "config/settings.yaml", group="outputs"),
    ]

    # ---- calibration and validation data ---------------------------------------------------------------------
    cl = P(D / "raw" / "nfip" / "state" / "*.parquet")
    tree = ast.parse((FLOOD / "scripts" / "12_validate_nfip.py").read_text(encoding="utf-8"))
    consts = {t.id: ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign)
              for t in n.targets if isinstance(t, ast.Name) and t.id in ("CPI", "RES_OCC")}
    cpi, res_occ = consts["CPI"], sorted(consts["RES_OCC"])
    m = documented(FLOOD, "scripts/14_calibrate_nfip.py", r"def claims_by_county\(part: str = \"s\", y0: int = (\d{4}), y1: int = (\d{4})\)")
    if m is None:
        raise SystemExit("cannot read the claim years used by the calibration")
    y0, y1 = int(m.group(1)), int(m.group(2))
    occ_in = ",".join(str(o) for o in res_occ)
    (n_claims_all, n_terr), = sql(f"SELECT count(*), count(DISTINCT state) FROM read_parquet('{cl}')")
    by_year = sql(f"""SELECT yearOfLoss, count(*), sum(coalesce(buildingDamageAmount,0) + coalesce(contentsDamageAmount,0))
                      FROM read_parquet('{cl}') WHERE occupancyType IN ({occ_in}) AND yearOfLoss BETWEEN {y0} AND {y1}
                      GROUP BY 1 ORDER BY 1""")
    n_claims = int(sum(r[1] for r in by_year))
    by_year = [(int(y), int(n), float(d)) for y, n, d in by_year]
    usd25 = float(sum(d * cpi[2025] / cpi[y] for y, n, d in by_year))
    S["claims_by_year"] = series(
        "NFIP residential claims used for calibration, by year of loss", "claims; US$ of 2025", "data/raw/nfip/state/*.parquet",
        [{"year": y, "claims": n, "damage_usd_2025": num(round(d * cpi[2025] / cpi[y]))} for y, n, d in by_year],
        note="Damage is the building and contents damage assessed by the adjuster, CPI-adjusted to 2025 dollars.")
    po = P(D / "raw" / "nfip" / "policies_sfha_2019" / "*.parquet")
    za, zv = r"^A(E|H|O|HB|OB|\d{1,2})?$", r"^V(E|\d{1,2})?$"       # rated zones kept by scripts/04b_postfirm.py
    (n_pol, n_pol_v), = sql(f"""SELECT count(*), count(*) FILTER (WHERE regexp_matches(z, '{zv}')) FROM
                                (SELECT upper(trim(coalesce(ratedFloodZone, ''))) AS z FROM read_parquet('{po}')
                                 WHERE occupancyType IN ({occ_in})) WHERE regexp_matches(z, '{za}') OR regexp_matches(z, '{zv}')""")
    bgp = P(D / "interim" / "postfirm" / "bg_postfirm.parquet")
    (n_bgp, n_sfha), = sql(f"SELECT count(*), sum(n_sfha) FROM read_parquet('{bgp}')")
    calj = json.loads((out / "validation" / "nfip_calibration.json").read_text())
    grid = P(D / "interim" / "calibration" / "grid_v5" / "*.parquet")
    (n_combo, n_grid_bld), = sql(f"""SELECT count(DISTINCT (tn, tu, td, thr)), sum(n_bld) FILTER (WHERE tn = {calj['best']['tn']} AND tu = {calj['best']['tu']}
                                     AND td = {calj['best']['td']} AND thr = {calj['best']['thr']}) FROM read_parquet('{grid}')""")
    F += [
        fact("claims_calibration", n_claims, "claims", "Insurance claims behind the calibration",
             f"NFIP residential claims with year of loss {y0} to {y1}, from {n_claims_all:,} claims downloaded for {n_terr} states and territories.",
             "data/raw/nfip/state/*.parquet", group="calibration", headline=True),
        fact("claims_damage_usd_2025", round(usd25), "US$ of 2025", "Claimed damage behind the calibration",
             "Building and contents damage assessed on those claims, CPI-adjusted to 2025 dollars.",
             "data/raw/nfip/state/*.parquet; scripts/12_validate_nfip.py", group="calibration"),
        fact("claim_years", len(by_year), "years", "Years of claims", f"Loss years {y0} to {y1}, each with claims.",
             "data/raw/nfip/state/*.parquet; scripts/14_calibrate_nfip.py", group="calibration"),
        fact("calibration_counties", len(pd.read_csv(out / "validation" / "nfip_calibration_best_by_county.csv", usecols=[0])), "counties",
             "Counties in the calibration",
             "Counties with at least 1,000 residential buildings and at least 99% of them computed, compared with their claims.",
             "data/outputs/validation/nfip_calibration_best_by_county.csv", group="calibration"),
        fact("calibration_runs", n_combo, "national runs", "National loss runs for calibration",
             f"Parameter combinations, each evaluated with the full loss engine for all {int(n_grid_bld):,} buildings under present climate.",
             "data/interim/calibration/grid_v5/*.parquet", group="calibration"),
        fact("calibration_building_runs", n_combo * int(n_grid_bld), "building runs", "Building loss runs for calibration",
             "Buildings times parameter combinations in the calibration grid.", "data/interim/calibration/grid_v5/*.parquet", group="calibration"),
        fact("policies_elevation", n_pol, "policies", "Insurance policies behind building elevation",
             f"NFIP residential policies in A and V zones effective in 2019 ({n_pol - n_pol_v:,} in A zones, {n_pol_v:,} in V zones), "
             "used for the share and height of elevated homes.", "data/raw/nfip/policies_sfha_2019/*.parquet", group="calibration"),
        fact("block_groups_elevation", n_bgp, "block groups", "Census block groups with an elevation profile",
             f"Block groups holding the {int(n_sfha):,} homes in FEMA flood zones, each with its own share of elevated homes.",
             "data/interim/postfirm/bg_postfirm.parquet", group="calibration"),
    ]
    m = documented(FLOOD, "docs/methodology.md", r"4,000 bootstrap samples")
    if m:
        F.append(fact("bootstrap_samples", 4000, "samples", "Bootstrap samples for the state factors",
                      "Resamples of the 45 loss years used to measure how noisy each state's claims record is.",
                      "docs/methodology.md", "documented", group="calibration"))
    m = documented(FLOOD, "README.md", r"32 cores, 64 GB RAM, NVIDIA RTX 4090")
    if m:
        F.append(fact("workstation_gpus", 1, "GPU", "GPUs used for the national run",
                      "The national model was computed on one workstation: 32 cores, 64 GB RAM and one NVIDIA RTX 4090.",
                      "README.md", "documented", group="simulation"))

    # ---- input data on disk -------------------------------------------------------------------------------
    prev_series = (previous or {}).get("series", {}).get("inputs_by_source")
    prev_facts = {f["id"]: f for f in (previous or {}).get("facts", [])}
    if skip_disk:
        if prev_series:
            S["inputs_by_source"] = prev_series
            F += [prev_facts[k] for k in ("input_bytes", "input_files") if k in prev_facts]
        else:
            warn("--skip-disk and no earlier scale.json: input sizes left out")
    else:
        rows, tot, files, arch = [], 0, 0, 0
        for d in sorted(p for p in (D / "raw").iterdir() if p.is_dir()):
            b, n, a = tree_size(d)
            rows.append({"id": d.name, "label": INPUT_LABELS.get(d.name, d.name), "bytes": b - a, "files": n, "archive_bytes": a})
            tot, files, arch = tot + b, files + n, arch + a
        rows.sort(key=lambda r: -r["bytes"])
        S["inputs_by_source"] = series(
            "Input data on disk by source", "bytes; files", "data/raw/*", rows,
            note="bytes excludes downloaded archive files (.zip, .7z, .gz) so that unpacked copies are not counted twice; "
                 "archive_bytes gives them. The river-flow record was streamed and is not on disk.")
        F += [
            fact("input_bytes", tot - arch, "bytes", "Input data on disk",
                 f"Size of the raw input folders, without the {arch / 1e9:.1f} GB of downloaded archives whose unpacked copies are counted. "
                 "The hourly river-flow record was streamed and is not included.", "data/raw/*", group="inputs"),
            fact("input_files", files, "files", "Input files", "Files in the raw input folders, archives included.", "data/raw/*", group="inputs"),
        ]
    folders = sorted(p.name for p in (D / "raw").iterdir() if p.is_dir())
    F.append(fact("input_sources", len(folders) + 1, "datasets", "Public datasets combined",
                  "Input datasets: " + ", ".join(sorted(INPUT_LABELS.get(n, n) for n in folders)) + "; and the streamed NOAA National Water Model record.",
                  "data/raw/*", group="inputs"))

    # ---- from raw records to the product: one chart ------------------------------------------------------------
    f = {x["id"]: x for x in F}
    stages = [("hourly_flows_read", "River flows read"), ("rain_cell_simulations", "Rainfall-flood cell simulations"),
              ("terrain_cells_processed", "Terrain cells processed"), ("elevation_cells", "Elevation cells"),
              ("loss_evaluations", "Building loss evaluations"), ("building_results_stored", "Building results stored"),
              ("structures_screened", "Structure records screened"), ("buildings", "Buildings modelled"),
              ("claims_calibration", "Insurance claims for calibration"), ("product_rows", "Rows in the ZIP product")]
    S["volume_ladder"] = series(
        "Record counts from raw inputs to the delivered product", "records", "see the fact with the same id",
        [{"id": k, "stage": lab, "records": f[k]["value"], "unit": f[k]["unit"], "kind": f[k]["kind"]} for k, lab in stages if k in f],
        kind="mixed", note="Different kinds of record; meant for a log-scale chart, not for adding up.")
    S["exposure_funnel"] = series(
        "From the national inventory to the buildings at risk", "buildings", "see the fact with the same id",
        [{"stage": "Structure records screened", "buildings": n_nsi},
         {"stage": "Residential buildings, all states", "buildings": n_res_all},
         {"stage": "Modelled (48 states and DC)", "buildings": n_bld},
         {"stage": "Behind flood defences", "buildings": int(n_def)},
         {"stage": "Wet in the 1-in-100-year flood", "buildings": int(n_wet)},
         {"stage": "In FEMA flood zones (A and V)", "buildings": int(n_sfha)}],
        note="The last three rows are subsets of the modelled buildings and overlap each other.")
    return {"name": "US residential flood loss model", "facts": F, "series": S}


# ---------------------------------------------------------------------------------------------- floodtwin
def floodtwin() -> dict:
    d = FLOODTWIN / "data"
    meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
    val = json.loads((d / "validation.json").read_text(encoding="utf-8"))
    ev = json.loads((d / "events.json").read_text(encoding="utf-8"))
    b = json.loads((d / "buildings.json").read_text(encoding="utf-8"))
    trees = json.loads((d / "trees.json").read_text(encoding="utf-8"))
    dx = float(val["grid_m"])
    k = int(round(dx / float(meta["dem_res"])))
    nx, ny = meta["dem_cols"] // k, meta["dem_rows"] // k
    cells = nx * ny
    cols = b["columns"]
    i_src = cols.index("height_src") if "height_src" in cols else None
    if i_src is None:           # the height source is the only text column holding "lidar"
        i_src = next(i for i, v in enumerate(b["rows"][0]) if v in meta["city"]["height_sources"])
    by_src: dict[str, int] = {}
    for r in b["rows"]:
        by_src[r[i_src]] = by_src.get(r[i_src], 0) + 1
    valued = [a for a in b["attrs"] if a and a.get("vs", 0) > 0]
    steps, sim_s = int(val["steps"]), float(val["series"][-1]["t"])
    stats = val["stats"]
    hwm = val["hwm"]
    mae = float(np.mean([abs(h["corrected"] - h["obs"]) for h in hwm]))
    mae_raw = float(np.mean([abs(h["raw"] - h["obs"]) for h in hwm]))
    if abs(mae - stats["corrected_all"]["mae"]) > 0.002:
        warn(f"FloodTwin: recomputed high-water-mark error {mae:.3f} m differs from the stored {stats['corrected_all']['mae']} m")
    height_labels = {"lidar": "Lidar point cloud", "osm_height": "OpenStreetMap height tag", "levels": "OpenStreetMap storeys",
                     "nsi_stories": "Storeys in the structure inventory", "default": "Default height"}
    n_files = [p for p in d.iterdir() if p.is_file()]
    src = "data/buildings.json"
    F = [
        fact("grid_cells", cells, "cells", "Grid cells solved",
             f"{nx:,} x {ny:,} cells at {dx:.0f} m over Hoboken and Manhattan's West Side, solved on the GPU in the browser.",
             "data/meta.json", headline=True),
        fact("cell_updates_per_replay", steps * cells, "cell updates", "Cell updates in one Hurricane Sandy replay",
             f"{steps:,} time steps x {cells:,} cells for the {sim_s / 3600:.0f}-hour replay used for validation.",
             "data/validation.json", "documented", headline=True),
        fact("time_steps_per_replay", steps, "time steps", "Time steps in one Hurricane Sandy replay",
             f"Steps of the validation run; the mean step is {sim_s / steps:.2f} s of storm time.", "data/validation.json", "documented"),
        fact("simulated_hours_per_replay", sim_s / 3600, "hours", "Storm hours in the replay",
             "Length of the Hurricane Sandy replay driven by the NOAA Battery water-level record.", "data/validation.json", "documented"),
        fact("area_km2", round(meta["grid"]["width_m"] * meta["grid"]["height_m"] / 1e6, 2), "km2", "Area modelled",
             f"{meta['grid']['width_m']:,} m x {meta['grid']['height_m']:,} m model domain.", "data/meta.json"),
        fact("terrain_cells", meta["dem_cols"] * meta["dem_rows"], "cells", "Terrain cells",
             f"{meta['dem_res']:.0f} m terrain grid built from USGS 1 m lidar elevation ({meta['dem_cols']:,} x {meta['dem_rows']:,}).", "data/meta.json"),
        fact("buildings", len(b["rows"]), "buildings", "Buildings in the scene",
             f"Building footprints in the model; {by_src.get('lidar', 0):,} have a height measured from lidar.", src, headline=True),
        fact("buildings_with_value", len(valued), "buildings", "Buildings with a value and a damage curve",
             "Buildings matched to the National Structure Inventory, each with a structure value, contents value and damage curve.", src),
        fact("structure_value_usd", sum(a["vs"] for a in valued), "US$", "Structure value in the scene",
             "Summed National Structure Inventory structure value of the matched buildings.", src),
        fact("residents", sum(a.get("pn", 0) for a in valued), "people", "Night-time residents",
             "Summed night-time population of the matched buildings (National Structure Inventory).", src),
        fact("trees", len(trees["rows"]), "trees", "Trees placed from lidar", "Individual trees detected in the lidar canopy.", "data/trees.json"),
        fact("high_water_marks", len(hwm), "high-water marks", "Surveyed high-water marks reproduced",
             f"USGS high-water marks of Hurricane Sandy compared with the simulated peak; mean absolute error {mae:.2f} m "
             f"with the waterfront correction, {mae_raw:.2f} m without.", "data/validation.json", headline=True),
        fact("high_water_mark_mae_m", round(mae, 3), "m", "Mean error at the high-water marks",
             f"Mean absolute difference between observed and simulated peak level at the {len(hwm)} marks, with the waterfront correction.",
             "data/validation.json"),
        fact("peak_flooded_area_km2", val["flooded_area_km2_peak"], "km2", "Flooded area at the peak of Sandy",
             "Simulated flooded area at the peak of the Hurricane Sandy replay.", "data/validation.json", "documented"),
        fact("damage_curve_claims", ev["vulnerability"]["claims"], "claims", "Insurance claims behind the damage curves",
             f"NFIP claims the {ev['vulnerability']['model']} damage curves ({ev['vulnerability']['model_version']}) were fitted to.",
             "data/events.json", "documented"),
        fact("data_sources", len(meta["sources"]), "datasets", "Public datasets combined",
             "Sources listed in the model metadata: " + "; ".join(x["name"] for x in meta["sources"]) + ".", "data/meta.json"),
        fact("data_bytes", sum(p.stat().st_size for p in n_files), "bytes", "Model data shipped to the browser",
             f"Size of the {len(n_files)} prepared data files: terrain, imagery, buildings, events and validation.", "data/*"),
    ]
    S = {
        "building_height_sources": series("Where each building height comes from", "buildings", src,
                                          [{"source": height_labels.get(s, s), "buildings": n}
                                           for s, n in sorted(by_src.items(), key=lambda x: -x[1])]),
        "flood_growth": series("Flooded area and water level through the Sandy replay", "km2; m NAVD88", "data/validation.json",
                               [{"t_s": x["t"], "stage_m": x["stage"], "area_km2": x["area_km2"], "volume_hm3": x["volume_hm3"]}
                                for x in val["series"]], kind="documented"),
    }
    return {"name": "FloodTwin (Hoboken and Manhattan West Side)", "facts": F, "series": S}


# ---------------------------------------------------------------------------------------------- hurricane
def hurricane() -> dict:
    H = HURRICANE
    bundle = json.loads((H / "web" / "bundle.json").read_text(encoding="utf-8"))
    fr = pd.read_csv(H / "data" / "processed" / "fragility.csv", usecols=["county_fips", "damage"], dtype={"county_fips": str})
    fr_cols = list(pd.read_csv(H / "data" / "processed" / "fragility.csv", nrows=0).columns)
    hl = pd.read_csv(H / "data" / "processed" / "household_loss.csv", usecols=["storm", "year", "state", "geoid", "loss", "wind_ms"],
                     dtype={"geoid": str})
    ihp = json.loads((H / "data" / "raw" / "ihp_counts.json").read_text(encoding="utf-8"))
    match = json.loads((H / "reports" / "fragility_matching.json").read_text(encoding="utf-8"))
    qa_f = pd.read_csv(H / "reports" / "qa_fragility.csv")
    qa_l = pd.read_csv(H / "reports" / "qa_loss.csv")
    n_points = len(pd.read_csv(H / "data" / "raw" / "fema_rs_wind_points.csv", usecols=[0]))
    n_nsi = len(pd.read_csv(H / "data" / "raw" / "nsi_structures.csv", usecols=[0]))
    tree = ast.parse((H / "scripts" / "build_loss.py").read_text(encoding="utf-8"))
    to_year = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign)
                   for t in n.targets if isinstance(t, ast.Name) and t.id == "TO_YEAR")

    sys.path.insert(0, str(H))
    from hurricanevuln import windfield as W
    storms = W.parse_hurdat2(H / "data" / "raw" / "hurdat2_atlantic.txt")
    n_fix_all = int(sum(len(s["track"]) for s in storms.values()))
    years_all = (min(s["year"] for s in storms.values()), max(s["year"] for s in storms.values()))
    rows, wind_eval, fixes_used, steps_used = [], 0, 0, 0
    for storm, g in hl.groupby("storm"):
        name, year = storm.rsplit(" ", 1)
        tr = W.find(storms, name, int(year))["track"]
        steps = len(W.interpolate(tr))
        sites = int(g.geoid.nunique())
        wind_eval += sites * steps
        fixes_used += len(tr)
        steps_used += steps
        rows.append({"storm": name, "year": int(year), "homes": int(len(g)), "block_groups": sites, "states": int(g.state.nunique()),
                     "track_fixes": int(len(tr)), "track_steps": int(steps), "verified_loss_usd": num(round(g.loss.sum()))})
    ev = match and list(match)[0]                                   # "2018 Hurricane Michael"
    name_m, year_m = "Michael", 2018
    steps_m = len(W.interpolate(W.find(storms, name_m, year_m)["track"]))
    wind_eval += len(fr) * steps_m
    rows.sort(key=lambda r: (r["year"], r["storm"]))
    n_dmg, n_sev = int((fr.damage > 0).sum()), int((fr.damage == 2).sum())
    elig, pulled = sum(v["eligible"] for v in ihp.values()), sum(v["pulled"] for v in ihp.values())
    inside = sum(x["lo80"] <= x["obs_mean"] <= x["hi80"] for x in bundle["storm_intervals"])
    src_h, src_f = "data/processed/household_loss.csv", "data/processed/fragility.csv"
    F = [
        fact("homes_inspected", len(hl), "homes", "Inspected homes in the loss model",
             f"Owner-occupied primary residences with a FEMA inspection, {hl.storm.nunique()} storms from {hl.year.min()} to {hl.year.max()}.",
             src_h, headline=True),
        fact("storms", hl.storm.nunique(), "storms", "Hurricanes in the loss model",
             ", ".join(f"{r['storm']} {r['year']}" for r in rows) + ".", src_h, headline=True),
        fact("buildings_observed", len(fr), "buildings", "Buildings with an observed outcome",
             f"Buildings in Hurricane Michael's FEMA-assessed footprint ({fr.county_fips.nunique()} counties), each recorded as damaged or not: "
             f"{n_dmg:,} with a FEMA damage record, {n_sev:,} of them Major or Destroyed.", src_f, headline=True),
        fact("inspections_available", elig, "inspections", "FEMA home inspections available",
             f"Owner-occupied registrations with a returned inspection in {len(ihp)} disaster declarations; {pulled:,} were pulled "
             "(at most 60,000 per declaration).", "data/raw/ihp_counts.json", "documented"),
        fact("disaster_declarations", len(ihp), "declarations", "Disaster declarations covered",
             "FEMA major disaster declarations whose home inspections were pulled for the storms in the model.",
             "data/raw/ihp_counts.json", "documented"),
        fact("verified_loss_usd", round(hl.loss.sum()), f"US$ of {to_year}", "FEMA-verified loss in the data",
             f"Summed FEMA-verified repair cost of the inspected homes, CPI-adjusted to {to_year} dollars.", src_h),
        fact("wind_evaluations", wind_eval, "wind evaluations", "Wind-field evaluations",
             f"Peak wind is the maximum over 15-minute track steps at every site: {len(fr):,} buildings x {steps_m:,} steps for Michael, "
             "plus every census block group with inspected homes x the steps of its storm.",
             "hurricanevuln/windfield.py; data/processed/*.csv", headline=True),
        fact("track_steps", steps_used, "track steps", "Storm positions evaluated",
             f"15-minute positions interpolated from {fixes_used:,} best-track fixes of the {hl.storm.nunique()} storms.",
             "data/raw/hurdat2_atlantic.txt"),
        fact("best_track_fixes", n_fix_all, "track fixes", "Best-track fixes read",
             f"Six-hourly and landfall fixes of {len(storms):,} Atlantic storms, {years_all[0]} to {years_all[1]} (NOAA HURDAT2).",
             "data/raw/hurdat2_atlantic.txt"),
        fact("block_groups", hl.geoid.nunique(), "block groups", "Census block groups with inspected homes",
             f"Block groups in {hl.geoid.str[:5].nunique():,} counties and {hl.state.nunique()} states and territories.", src_h),
        fact("damage_points", n_points, "damage points", "FEMA damage assessment points",
             f"FEMA remote-sensing wind damage points; {match[ev]['matched']:,} of the {match[ev]['points_in_tiles']:,} in Michael's tiles were "
             f"matched to a building (median distance {match[ev]['median_distance_m']:.1f} m).",
             "data/raw/fema_rs_wind_points.csv; reports/fragility_matching.json"),
        fact("parcels", bundle["meta"]["n_parcels"], "parcels", "Florida parcel records joined",
             "Parcel-roll records of the Florida Panhandle counties, giving each building its own year built and use.",
             "web/bundle.json", "documented"),
        fact("structure_records", n_nsi, "structure records", "Structure records in the assessed area",
             "National Structure Inventory records in Michael's assessed map tiles.", "data/raw/nsi_structures.csv"),
        fact("fields_per_building", len(fr_cols), "fields", "Fields per building record",
             "Columns of the building table: location, construction, occupancy, storeys, foundation, era, size, value, wind and outcome.", src_f),
        fact("storms_inside_range", inside, "storms", "Withheld storms inside the predicted range",
             f"Of {len(bundle['storm_intervals'])} storms, each predicted by a model fitted without it, the number whose mean verified loss "
             "fell inside the 80% range.", "web/bundle.json"),
    ]
    S = {
        "homes_by_storm": series("Inspected homes by storm", "homes", src_h, rows),
        "fragility_funnel": series("From raw records to the building table (Hurricane Michael)", "records", "reports/qa_fragility.csv",
                                   [{"step": r.step, "records": int(r.records)} for r in qa_f.itertuples()], kind="documented"),
        "loss_funnel": series("From inspections to the household loss table", "records", "reports/qa_loss.csv",
                              [{"step": r.step, "records": int(r.records)} for r in qa_l.itertuples()], kind="documented"),
        "damage_levels": series("Observed outcome of the Michael buildings", "buildings", src_f,
                                [{"level": "No FEMA damage record", "buildings": int((fr.damage == 0).sum())},
                                 {"level": "Affected or Minor", "buildings": int((fr.damage == 1).sum())},
                                 {"level": "Major or Destroyed", "buildings": n_sev}]),
    }
    return {"name": "Hurricane vulnerability model", "facts": F, "series": S}


# ----------------------------------------------------------------------------------------------- wildfire
def wildfire() -> dict:
    Wf = WILDFIRE
    st = pd.read_csv(Wf / "data" / "processed" / "dins_structures.csv", usecols=["event", "year", "county", "damage", "burnt", "asset"])
    raw_cols = list(pd.read_csv(Wf / "data" / "raw" / "dins.csv", nrows=0).columns)
    qa = pd.read_csv(Wf / "reports" / "qa_ingestion.csv")
    credits = json.loads((Wf / "data" / "processed" / "credits.json").read_text(encoding="utf-8"))
    bundle = json.loads((Wf / "web" / "bundle.json").read_text(encoding="utf-8"))
    oos = sum(1 for _ in open(Wf / "data" / "processed" / "oos_predictions.csv", encoding="utf-8")) - 1
    grades: dict[str, int] = {}
    for r in credits["rows"]:
        grades[r["grade"]] = grades.get(r["grade"], 0) + 1
    iv = bundle["bench"]["intervals"]
    inside = sum(x["lo80"] <= x["rate"] <= x["hi80"] for x in iv)
    n_pulled = len(pd.read_csv(Wf / "data" / "raw" / "dins.csv", usecols=[0]))
    if n_pulled != int(qa.records.iloc[0]):
        warn(f"wildfire: raw inspection rows ({n_pulled:,}) differ from the ingestion report ({int(qa.records.iloc[0]):,})")
    n_des = int(st.burnt.sum())
    fires = (st.groupby("event").agg(year=("year", "first"), structures=("burnt", "size"), destroyed=("burnt", "sum"))
             .reset_index().sort_values("structures", ascending=False))
    top = fires.head(20)
    rest = fires.iloc[20:]
    by_fire = [{"fire": re.sub(r"\s+\d{4}$", "", r.event), "year": int(r.year), "structures": int(r.structures), "destroyed": int(r.destroyed)}
               for r in top.itertuples()]
    by_fire.append({"fire": f"{len(rest):,} other fires", "year": None, "structures": int(rest.structures.sum()),
                    "destroyed": int(rest.destroyed.sum())})
    levels = ["No damage", "Affected (up to 10%)", "Minor (10 to 25%)", "Major (25 to 50%)", "Destroyed (over 50%)"]
    src = "data/processed/dins_structures.csv"
    F = [
        fact("structures", len(st), "structures", "Inspected structures in the model",
             f"Structures with an assessed outcome after a wildfire: {int((st.asset == 'residential').sum()):,} homes and "
             f"{int((st.asset == 'commercial').sum()):,} commercial, institutional and infrastructure buildings (CAL FIRE damage inspections).",
             src, headline=True),
        fact("fires", st.event.nunique(), "fires", "Wildfires covered",
             f"California fires from {st.year.min()} to {st.year.max()} with inspected structures, in {st.county.nunique()} counties.", src, headline=True),
        fact("structures_destroyed", n_des, "structures", "Structures recorded as destroyed",
             f"Inspected structures in the band Destroyed (over 50%); the other {len(st) - n_des:,} survived with no, light or major damage.",
             src, headline=True),
        fact("homes", int((st.asset == "residential").sum()), "homes", "Homes inspected",
             f"Residential structures in the analysis table; {int(st.burnt[st.asset == 'residential'].sum()):,} of them were destroyed.", src),
        fact("commercial_buildings", int((st.asset == "commercial").sum()), "buildings", "Commercial buildings inspected",
             "Commercial, institutional, mixed-use and infrastructure buildings in the analysis table.", src),
        fact("counties", st.county.nunique(), "counties", "California counties with inspected structures",
             "Counties named on the inspection records in the analysis table.", src),
        fact("records_pulled", n_pulled, "inspection records", "Inspection records pulled",
             f"All records of the CAL FIRE damage inspection service, {len(raw_cols)} fields each, before filtering to fires from 2018 and to buildings.",
             "data/raw/dins.csv"),
        fact("fields_per_record", len(raw_cols), "fields", "Fields per inspection record",
             "Columns of the inspection record as downloaded: damage, structure type, roof, eaves, vents, siding, windows, decks, fences, "
             "year built and more. Street addresses and parcel numbers are dropped at download.", "data/raw/dins.csv"),
        fact("fire_years", st.year.nunique(), "years", "Fire seasons covered", f"Incident years {st.year.min()} to {st.year.max()}.", src),
        fact("credits_tested", len(credits["rows"]), "feature levels", "Mitigation features tested",
             f"Feature levels estimated three ways (full survey, complete records, standing homes): {grades.get('supported', 0)} supported, "
             f"{grades.get('contested', 0)} contested, {grades.get('consumed', 0)} not identifiable from post-fire surveys.",
             "data/processed/credits.json", headline=True),
        fact("credits_supported", grades.get("supported", 0), "feature levels", "Mitigation features supported by the evidence",
             "Feature levels whose effect holds across the three estimates.", "data/processed/credits.json"),
        fact("fires_withheld", len(iv), "fires", "Fires withheld for testing",
             f"Each fire was predicted by a model fitted without it; the destroyed share of {inside} fires fell inside the 80% range.",
             "web/bundle.json"),
        fact("out_of_sample_predictions", oos, "predictions", "Out-of-sample predictions scored",
             "Structures scored by a model that never saw their fire.", "data/processed/oos_predictions.csv"),
        fact("bootstrap_replicates", credits["bootstrap"], "replicates", "Bootstrap replicates for the credits",
             "Fire-clustered resamples behind the interval of each feature effect.", "data/processed/credits.json", "documented"),
        fact("homes_complete_records", credits["n"]["complete"], "homes", "Homes with complete records",
             "Homes with every graded feature recorded; one of the three samples each credit is estimated on.",
             "data/processed/credits.json", "documented"),
    ]
    S = {
        "structures_by_fire": series("Inspected structures by fire, largest first", "structures", src, by_fire),
        "structures_by_year": series("Inspected structures by incident year", "structures", src,
                                     [{"year": int(y), "fires": int(g.event.nunique()), "structures": int(len(g)), "destroyed": int(g.burnt.sum())}
                                      for y, g in st.groupby("year")]),
        "damage_levels": series("Recorded damage band", "structures", src,
                                [{"level": levels[int(k)], "structures": int(n)} for k, n in st.damage.value_counts().sort_index().items()]),
        "ingestion_funnel": series("From the inspection service to the analysis table", "records", "reports/qa_ingestion.csv",
                                   [{"step": r.step, "records": int(r.records)} for r in qa.itertuples()], kind="documented"),
        "credit_grades": series("Mitigation feature levels by grade", "feature levels", "data/processed/credits.json",
                                [{"grade": "Supported", "levels": grades.get("supported", 0)},
                                 {"grade": "Contested", "levels": grades.get("contested", 0)},
                                 {"grade": "Not identifiable", "levels": grades.get("consumed", 0)}]),
    }
    return {"name": "Wildfire vulnerability model", "facts": F, "series": S}


# --------------------------------------------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--skip-disk", action="store_true")
    ap.add_argument("--only", default="", help="comma-separated products to rebuild")
    args = ap.parse_args()
    previous = json.loads(DST.read_text(encoding="utf-8")) if DST.exists() else {}
    only = {s.strip() for s in args.only.split(",") if s.strip()}
    builders = {"flood": lambda: flood(args.skip_disk, previous.get("flood")), "floodtwin": floodtwin,
                "hurricane": hurricane, "wildfire": wildfire}
    data = {"about": "How much data and computation sits behind each product. kind = computed: counted by tools/build_scale_data.py "
                     "from the product's data files; documented: taken from the product's documentation, logs or run metadata and "
                     "checked against that text at build time. Sources are paths inside each product."}
    for key, fn in builders.items():
        if only and key not in only:
            if key in previous:
                data[key] = previous[key]
            continue
        t0 = time.time()
        print(f"{key} ...", flush=True)
        data[key] = fn()
        print(f"  {len(data[key]['facts'])} facts, {len(data[key]['series'])} series in {time.time() - t0:.0f} s", flush=True)
    DST.parent.mkdir(parents=True, exist_ok=True)
    DST.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    for key in builders:
        if key not in data:
            continue
        print(f"\n{data[key]['name']}")
        for f in data[key]["facts"]:
            v = f["value"]
            print(f"  {'*' if f.get('headline') else ' '} {f['id']:<28} {v:>22,.3f}  {f['unit']:<20} [{f['kind']}]" if isinstance(v, float)
                  else f"  {'*' if f.get('headline') else ' '} {f['id']:<28} {v:>22,}  {f['unit']:<20} [{f['kind']}]")
    if WARNINGS:
        print(f"\n{len(WARNINGS)} warning(s):")
        for w in WARNINGS:
            print("  -", w)
    print(f"\nwrote {DST} ({DST.stat().st_size / 1e3:.1f} KB)")


if __name__ == "__main__":
    main()
