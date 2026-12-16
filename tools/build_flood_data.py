"""Build public/data/flood/: the data behind the flood product page.

  states.json    v1.1 results by state (the 48 contiguous states and DC) and the national totals
  counties.json  v1.1 results by county (5-digit FIPS)
  states_structure.json, counties_structure.json
                 the same tables with losses to the structure alone (no contents) and the structure value; the page
                 loads them only when the visitor asks for structure losses
  samples.json   the full product record of six sample ZIP codes, plus their losses at every return period, both for
                 structure and contents and for the structure alone

State and county figures are sums of the product's building-level results: the same buildings, the same joins
and the same definitions as the ZIP product (flood project, scripts/10_aggregate_zip.py), grouped by the county
each building stands in instead of its ZIP code. Nothing is modelled here. The state calibration factors and the
post-FIRM elevation are already inside the building-level results.

Only aggregates leave this script. A county with fewer than five residential structures is published as
missing. ZIP-level values are written for the six sample ZIP codes only.

The script stops unless the county table reproduces the product's own national summary (buildings, every
metric, peril, scenario and defence assumption), and it prints how the state totals compare with the product's
state summary, which assigns whole ZIP codes to one state.

Inputs (override with environment variables):
  ECI_FLOOD        the US residential flood product (data/processed/risk, data/processed/risk_structure,
                   data/processed/exposure, data/outputs, config/, docs/, src/); default: a checkout next to this
                   project
  ECI_FLOOD_CACHE  optional parquet file that keeps the aggregated county table between runs (the aggregation
                   reads every building, about two minutes; the structure-only table is kept next to it with the
                   ending _structure); delete both after the product changes
The county boundaries, public/data/flood/us-albers-10m.json, must exist (tools/build_us_albers.mjs): county and
state names come from it and the county codes of the two files are checked against each other.

Usage:  python tools/build_flood_data.py        (in the flood project's Python environment: duckdb, pandas, pyyaml)
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import time
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
# default: the flood project checked out next to this one
FLOOD = Path(os.environ.get("ECI_FLOOD", ROOT.parent / "flood-risk-atlas"))
CACHE = os.environ.get("ECI_FLOOD_CACHE")
OUT = ROOT / "public" / "data" / "flood"
BOUNDARIES = OUT / "us-albers-10m.json"

PERILS = ["combined", "fluvial", "pluvial", "coastal"]
DEFENDED = ["combined", "fluvial", "coastal"]     # perils the raised-crest variant changes (not pluvial)
MONEY = ("aal", "l100", "l1000")
MIN_STRUCTURES = 5
# sample ZIP codes: the six shown on the home page (tools/build_home_data.py)
SAMPLE_ZIPS = [("77096", "Houston, TX"), ("33931", "Fort Myers Beach, FL"), ("70380", "Morgan City, LA"),
               ("29401", "Charleston, SC"), ("11694", "Rockaway, NY"), ("07030", "Hoboken, NJ")]

sys.path.insert(0, str(FLOOD / "src"))
from floodrisk.config import path, return_periods, scenarios, settings  # noqa: E402

SCEN = scenarios()                                 # id -> {label, ssp, year}, in the product's order
FUTURE = [s for s in SCEN if s != "baseline"]


# ------------------------------------------------------------------------------------------------ aggregation
def aggregate(structure: bool = False) -> pd.DataFrame:
    """One row per county: the sums of scripts/10_aggregate_zip.py, grouped by county instead of ZIP.

    The building results are read one hydrologic region (HUC-2) at a time, so that the join stays in memory.
    With ``structure`` the losses are those of the structure alone (data/processed/risk_structure)."""
    cache = Path(CACHE) if CACHE else None
    if cache and structure:
        cache = cache.with_name(cache.stem + "_structure" + cache.suffix)
    if cache and cache.exists():
        print(f"county table: reusing {cache}")
        return pd.read_parquet(cache)
    rk = "risk_structure" if structure else "risk"
    rdir = path("processed", rk, "buildings")
    adir = path("processed", rk, "buildings_adapt")
    root = Path(os.environ.get("FLOODRISK_EXPOSURE_ROOT") or path("processed", "exposure"))
    expo = (root / "state=*" / "residential.parquet").as_posix()
    if not adir.exists() or not any(adir.glob("*.parquet")):
        sys.exit(f"the raised-crest results (data/processed/{rk}/buildings_adapt) are missing")

    def sums(adapt: bool) -> str:
        out = []
        for p in PERILS:
            for s in SCEN:
                for m in MONEY:
                    out.append(f"sum(r.{m}_{p}_{s}) AS {m}__{p}__{s}")
                out.append(f"sum(CASE WHEN r.d100_{p}_{s} > 0 THEN 1 ELSE 0 END) AS nfl100__{p}__{s}")
                if s in FUTURE and p in DEFENDED:           # raised-crest variant: defended homes only
                    for m in (*MONEY, "d100"):
                        v = f"coalesce(a.{m}_{p}_{s}, r.{m}_{p}_{s})" if adapt else f"r.{m}_{p}_{s}"
                        out.append(f"sum(CASE WHEN {v} > 0 THEN 1 ELSE 0 END) AS nfl100__{p}__{s}_adapt" if m == "d100"
                                   else f"sum({v}) AS {m}__{p}__{s}_adapt")
        return ", ".join(out)

    t0 = time.time()
    con = duckdb.connect()
    con.execute("PRAGMA threads=16")
    parts = []
    with tempfile.TemporaryDirectory(prefix="eci_flood_") as tmp:   # if DuckDB has to spill, not into the project
        con.execute(f"SET temp_directory='{Path(tmp).as_posix()}'")
        for h2 in sorted({f.name[:2] for f in rdir.glob("*.parquet")}):
            adapt = any(adir.glob(f"{h2}*.parquet"))
            join_a = f"LEFT JOIN read_parquet('{(adir / (h2 + '*.parquet')).as_posix()}') a USING (fd_id)" if adapt else ""
            parts.append(con.execute(f"""
              SELECT e.county_fips AS fips,
                     min(e.state_fips) AS state_fips, max(e.state_fips) AS state_fips_max,
                     count(*) AS n,
                     sum(coalesce(e.resunits, 1)) AS units,
                     sum(e.fullrep) AS value_struct,
                     sum(e.cont_fullrep) AS value_cont,
                     sum(CASE WHEN greatest(coalesce(r.protect_rp_fluvial, 0), coalesce(r.protect_rp_coastal, 0)) > 0
                              THEN 1 ELSE 0 END) AS n_defended,
                     sum(coalesce(r.p_postfirm, 0)) AS n_postfirm,
                     {sums(adapt)}
              FROM read_parquet('{(rdir / (h2 + '*.parquet')).as_posix()}') r
              JOIN (SELECT fd_id, county_fips, state_fips, resunits, fullrep, cont_fullrep
                    FROM read_parquet('{expo}', hive_partitioning=true) WHERE huc8 LIKE '{h2}%') e USING (fd_id)
              {join_a}
              WHERE r.zcta IS NOT NULL
              GROUP BY e.county_fips""").df())
            print(f"  region {h2}: {int(parts[-1].n.sum()):,} buildings ({time.time() - t0:.0f} s)", flush=True)
        con.close()
    tab = pd.concat(parts, ignore_index=True)                       # a county can lie in several regions
    st = tab.groupby("fips").agg(state_fips=("state_fips", "min"), state_fips_max=("state_fips_max", "max"))
    tab = st.join(tab.drop(columns=["state_fips", "state_fips_max"]).groupby("fips").sum()).reset_index()
    print(f"county table: {len(tab):,} counties, {int(tab.n.sum()):,} buildings, {time.time() - t0:.0f} s")
    if cache:
        cache.parent.mkdir(parents=True, exist_ok=True)
        tab.to_parquet(cache, index=False)
    return tab


def complete(tab: pd.DataFrame, structure: bool = False) -> pd.DataFrame:
    """The value the losses are measured against (structure and contents, or the structure alone), and the
    raised-crest columns the variant does not change (as in the ZIP product)."""
    extra = {"value": tab.value_struct if structure else tab.value_struct + tab.value_cont}
    for p in PERILS:
        for s in SCEN:
            for m in (*MONEY, "nfl100"):
                if f"{m}__{p}__{s}_adapt" not in tab.columns:
                    extra[f"{m}__{p}__{s}_adapt"] = tab[f"{m}__{p}__{s}"]
    return pd.concat([tab, pd.DataFrame(extra)], axis=1)


# ------------------------------------------------------------------------------------------------- formatting
def num(x: float, sig: int | None) -> float | int | None:
    """Thousand US dollars: 4 significant figures (counties) or the nearest thousand (sig=None)."""
    if x is None or not np.isfinite(x):
        return None
    v = round(float(x)) if sig is None else round(float(f"{float(x):.{sig}g}"), 3)
    return int(v) if v == int(v) else v


def money(col: pd.Series, sig: int | None, hide: np.ndarray) -> list:
    return [None if h else num(v / 1e3, sig) for v, h in zip(col.to_numpy(float), hide)]


def count(col: pd.Series, hide: np.ndarray) -> list:
    return [None if h else int(round(v)) for v, h in zip(col.to_numpy(float), hide)]


def pack(tab: pd.DataFrame, sig: int | None, hide: np.ndarray) -> dict:
    """Column arrays: metric -> defence -> scenario -> peril. Under raised crests a value that equals the
    fixed-crest one (after rounding) is written as null: most areas have no defended homes."""
    out = {"n": count(tab.n, hide), "units": count(tab.units, hide), "value": money(tab.value, sig, hide),
           "n_defended": count(tab.n_defended, hide), "n_postfirm": count(tab.n_postfirm, hide)}
    for m in (*MONEY, "nfl100"):
        f = (lambda c: money(c, sig, hide)) if m in MONEY else (lambda c: count(c, hide))
        fixed = {s: {p: f(tab[f"{m}__{p}__{s}"]) for p in PERILS} for s in SCEN}
        raised = {s: {p: [None if a == b else a for a, b in zip(f(tab[f"{m}__{p}__{s}_adapt"]), fixed[s][p])]
                      for p in DEFENDED} for s in FUTURE}
        out[m] = {"fixed": fixed, "raised": raised}
    return out


def meta(level: str, rounding: str, structure: bool = False) -> dict:
    cover = "the structure alone (contents left out)" if structure else "structure and contents"
    val = "full replacement cost of the structures" if structure else "full replacement cost of structures and contents"
    return {
        "loss_basis": cover,
        "product": settings()["project"]["name"], "model_version": settings()["project"]["version"],
        "exposure_vintage": settings()["exposure"]["nsi_version"], "price_level": settings()["exposure"]["price_level"],
        "level": level,
        "coverage": "the 48 contiguous states and the District of Columbia; Alaska and Hawaii are not modelled",
        "basis": "sums over the residential buildings standing in each area (same buildings and definitions as the "
                 "ZIP product)",
        "money_unit": "thousand USD", "money_rounding": rounding,
        "scenarios": [{"id": k, "label": v["label"], "ssp": v["ssp"] or "present", "year": int(v["year"])}
                      for k, v in SCEN.items()],
        "perils": {"combined": "all flood types, the deepest water at each return period", "fluvial": "river flooding",
                   "pluvial": "surface-water flooding from rainfall", "coastal": "storm tide"},
        "defence": {"fixed": "fixed-crest: flood defences keep today's crest height (default)",
                    "raised": "raised-crest: defences are raised with the hazard and keep their design standard"},
        "layout": "aal, l100, l1000 and nfl100 are nested as metric -> defence -> scenario id -> peril -> array "
                  "aligned with fips. 'raised' holds only what the variant changes: the four future scenarios and "
                  "the perils combined, fluvial and coastal, and inside those arrays null means 'same as fixed'. "
                  "Read a raised-crest value as raised[scenario]?.[peril]?.[i] ?? fixed[scenario][peril][i].",
        "raised_note": "Raised crests keep each defence at its design standard in the scenario's own hazard. Where "
                       "the scenario's hazard is lower than today's, that crest is lower than today's and the "
                       "raised-crest loss is slightly higher than the fixed-crest loss.",
        "fields": {
            "fips": "FIPS code",
            "name": "name",
            "n": "residential structures (Hazus RES1, RES2, RES3A-F); count",
            "units": "housing units in those structures; count",
            "value": f"{val}; thousand USD",
            "n_defended": "residential buildings behind a flood defence for river or coastal flooding; count",
            "n_postfirm": "expected number of residential buildings in the SFHA built after the community's first "
                          "flood map and therefore elevated; count",
            "aal": f"average annual loss, {cover}; thousand USD per year",
            "l100": f"conditional loss, {cover}, when each building experiences its own 1-in-100-year flood, summed; "
                    "thousand USD",
            "l1000": f"conditional loss, {cover}, when each building experiences its own 1-in-1,000-year flood, "
                     "summed; thousand USD",
            "nfl100": "residential buildings with water at the building in the 1-in-100-year flood; count",
        },
        "ratios": "aal / value is the product's aal_ratio (multiply by 10,000 for basis points of value); "
                  "l100 / value and l1000 / value are l100_ratio and l1000_ratio; nfl100 / n is pct_bldg_flooded_100yr",
    }


def dump(obj: dict, name: str) -> Path:
    dst = OUT / name
    dst.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {dst.relative_to(ROOT).as_posix()} ({dst.stat().st_size / 1024:.0f} KB)")
    return dst


# ------------------------------------------------------------------------------------------- states, counties
def boundaries() -> tuple[dict, dict]:
    if not BOUNDARIES.exists():
        sys.exit(f"{BOUNDARIES} is missing: build it first with tools/build_us_albers.mjs")
    topo = json.loads(BOUNDARIES.read_text(encoding="utf-8"))["objects"]
    return ({g["id"]: g["properties"]["name"] for g in topo["counties"]["geometries"]},
            {g["id"]: g["properties"]["name"] for g in topo["states"]["geometries"]})


def state_abbr() -> dict:
    t = pd.read_csv(path("raw", "census", "national_county2020.txt"), sep="|", dtype=str)
    return dict(zip(t.STATEFP, t.STATE))


def reconcile(tab: pd.DataFrame, st: pd.DataFrame, structure: bool = False) -> dict:
    """Totals against the product's own summaries (data/outputs)."""
    col = "_struct_usd" if structure else "_usd"                     # summary columns of this loss basis
    val = "value_struct_usd" if structure else "value_total_usd"
    out = path("outputs")
    nat = pd.read_csv(out / "summary_national.csv")
    worst, worst_key = 0.0, ""
    for _, r in nat.iterrows():
        suf = "" if r.defence_scenario == "fixed-crest" else "_adapt"
        for m in MONEY:
            mine, ref = float(tab[f"{m}__{r.peril}__{r.scenario_id}{suf}"].sum()), float(r[f"{m}{col}"])
            d = abs(mine - ref) / ref if ref else abs(mine)
            if d > worst:
                worst, worst_key = d, f"{m} {r.peril} {r.scenario_id} {r.defence_scenario}"
        if int(tab[f"nfl100__{r.peril}__{r.scenario_id}{suf}"].sum()) != int(r.n_bldg_flooded_100yr):
            sys.exit(f"flooded-building count differs from summary_national.csv: {r.peril} {r.scenario_id}")
    base = nat[(nat.peril == "combined") & (nat.scenario_id == "baseline") & (nat.defence_scenario == "fixed-crest")].iloc[0]
    if int(tab.n.sum()) != int(base.n_res_buildings) or worst > 1e-7:
        sys.exit(f"county table does not reproduce summary_national.csv (worst relative difference {worst:.2e}, {worst_key})")
    rec = {"national_buildings": int(tab.n.sum()), "national_aal_usd": float(tab["aal__combined__baseline"].sum()),
           "national_aal_ref_usd": float(base[f"aal{col}"]), "national_worst_rel_diff": worst,
           "national_value_rel_diff": abs(float(tab.value.sum()) - float(base[val])) / float(base[val])}

    # the product's state summary puts every ZIP in the state of most of its buildings; here a building counts
    # in the state it stands in, so ZIP codes that cross a state line move a little between neighbours
    ref = pd.read_csv(out / "summary_state.csv", dtype={"state_fips": str})
    ref = ref[(ref.peril == "combined") & (ref.scenario_id == "baseline") & (ref.defence_scenario == "fixed-crest")]
    ref = ref.set_index("state_fips")
    mine = st.set_index("fips")
    if set(ref.index) != set(mine.index):
        sys.exit(f"states differ from summary_state.csv: {sorted(set(ref.index) ^ set(mine.index))}")
    d = pd.DataFrame({"aal": mine["aal__combined__baseline"], "aal_ref": ref[f"aal{col}"], "n": mine.n, "n_ref": ref.n_res_buildings,
                      "l100": mine["l100__combined__baseline"], "l100_ref": ref[f"l100{col}"]})
    d["aal_rel"] = d.aal / d.aal_ref - 1
    d["n_diff"] = d.n - d.n_ref
    d["l100_rel"] = d.l100 / d.l100_ref - 1
    rec["state_vs_summary"] = d
    return rec


def top_bottom(tab: pd.DataFrame, names: dict, abbr: dict) -> None:
    t = tab[tab.n >= MIN_STRUCTURES].copy()
    t["aal"] = t["aal__combined__baseline"]
    t["bp"] = t.aal / t.value * 1e4
    t["label"] = [f"{f} {names.get(f, '?')}, {abbr.get(f[:2], '?')}" for f in t.fips]
    for key, title, fmt in (("aal", "average annual loss, US$", lambda v: f"${v / 1e6:,.2f}M"),
                            ("bp", "average annual loss, basis points of value", lambda v: f"{v:.2f} bp")):
        s = t.sort_values(key, ascending=False)
        print(f"  highest by {title}:")
        for _, r in s.head(5).iterrows():
            print(f"    {r.label}: {fmt(r[key])} (AAL ${r.aal / 1e6:,.2f}M, {r.bp:.2f} bp, {int(r.n):,} structures)")
        print(f"  lowest by {title}:")
        for _, r in s.tail(5).iloc[::-1].iterrows():
            print(f"    {r.label}: {fmt(r[key])} (AAL ${r.aal / 1e3:,.1f}K, {r.bp:.3f} bp, {int(r.n):,} structures)")


def states_counties(structure: bool = False) -> None:
    print("\n== losses to " + ("the structure alone" if structure else "structure and contents"))
    ending = "_structure.json" if structure else ".json"
    cnames, snames = boundaries()
    abbr = state_abbr()
    tab = complete(aggregate(structure), structure)
    if (tab.state_fips != tab.state_fips_max).any() or (tab.state_fips != tab.fips.str[:2]).any():
        sys.exit("a county code maps to more than one state")
    numeric = [c for c in tab.columns if c not in ("fips", "state_fips", "state_fips_max")]
    st = tab.groupby("state_fips")[numeric].sum().reset_index().rename(columns={"state_fips": "fips"})
    nat = tab[numeric].sum().to_frame().T

    rec = reconcile(tab, st, structure)
    print(f"national: {rec['national_buildings']:,} buildings; AAL ${rec['national_aal_usd'] / 1e9:.4f} bn against "
          f"${rec['national_aal_ref_usd'] / 1e9:.4f} bn in summary_national.csv; worst relative difference over every "
          f"metric, peril, scenario and defence {rec['national_worst_rel_diff']:.1e}; value {rec['national_value_rel_diff']:.1e}")
    d = rec["state_vs_summary"]
    print(f"states against summary_state.csv (baseline, combined): AAL difference between {d.aal_rel.min() * 100:+.2f}% and "
          f"{d.aal_rel.max() * 100:+.2f}%, median absolute {d.aal_rel.abs().median() * 100:.3f}%; "
          f"{int((d.aal_rel.abs() > 0.01).sum())} states differ by more than 1%")
    worst = d.reindex(d.aal_rel.abs().sort_values(ascending=False).index).head(8)
    for f, r in worst.iterrows():
        print(f"    {abbr.get(f, f)}: AAL ${r.aal / 1e6:,.1f}M here, ${r.aal_ref / 1e6:,.1f}M in the summary ({r.aal_rel * 100:+.2f}%); "
              f"buildings {int(r.n_diff):+,}; 1-in-100 loss {r.l100_rel * 100:+.2f}%")

    # counties: check the codes against the boundary file in both directions
    in_map = set(cnames)
    missing_shape = sorted(set(tab.fips) - in_map)
    no_data = sorted(in_map - set(tab.fips))
    no_data_states = sorted({f[:2] for f in no_data})
    whole = [s for s in no_data_states if not any(f[:2] == s for f in tab.fips)]
    stray = [f for f in no_data if f[:2] not in whole]
    print(f"county codes: {len(tab)} in the product, {len(in_map)} in the boundary file; in the product without a shape: "
          f"{missing_shape or 'none'}; shapes without results: {len(no_data)} "
          f"({', '.join(f'{snames[s]} {sum(f[:2] == s for f in no_data)}' for s in whole)}"
          f"{'; others: ' + ', '.join(stray) if stray else ''})")
    if missing_shape:
        sys.exit("counties of the product are missing from the boundary file")

    hide = (tab.n < MIN_STRUCTURES).to_numpy()
    suppressed = tab.fips[hide].tolist()
    print(f"counties with fewer than {MIN_STRUCTURES} structures, published as missing: {len(suppressed)} {suppressed}")

    m = meta("county", "4 significant figures", structure)
    m["fields"]["fips"] = "5-digit county FIPS code, current vintage (Connecticut by planning region)"
    m["fields"]["name"] = "county name as in the Census Bureau's 2023 boundary file"
    m.update({"n_counties": int(len(tab)), "suppress_below_structures": MIN_STRUCTURES, "suppressed": suppressed,
              "not_modelled_states": whole, "not_modelled_other": stray,
              "boundaries": "us-albers-10m.json: US Census Bureau cartographic boundaries 2023 (1:5,000,000), projected "
                            "with d3.geoAlbersUsa to 975 x 610, TopoJSON objects counties, states, nation"})
    counties = {"meta": m, "fips": tab.fips.tolist(), "name": [cnames[f] for f in tab.fips]}
    counties.update(pack(tab, 4, hide))
    dump(counties, "counties" + ending)

    none = np.zeros(len(st), bool)
    m = meta("state", "nearest thousand", structure)
    m["fields"]["fips"] = "2-digit state FIPS code"
    m["fields"]["abbr"] = "postal abbreviation"
    m["fields"]["name"] = "state name"
    m["national"] = "the same fields for the whole product, as single values"
    m["note"] = ("A building counts in the state it stands in, so a state equals the sum of its counties. The product's "
                 "summary_state.csv assigns each ZIP code to the state of most of its buildings and differs slightly.")
    states = {"meta": m, "fips": st.fips.tolist(), "abbr": [abbr[f] for f in st.fips], "name": [snames[f] for f in st.fips]}
    states.update(pack(st, None, none))
    national = pack(nat, None, np.zeros(1, bool))
    states["national"] = json.loads(json.dumps(national), object_hook=lambda o: {k: (v[0] if isinstance(v, list) else v)
                                                                                 for k, v in o.items()})
    dump(states, "states" + ending)

    # rounding: published county values against published state values
    pub = pd.DataFrame({"st": [f[:2] for f in counties["fips"]], "aal": counties["aal"]["fixed"]["baseline"]["combined"]})
    s_pub = dict(zip(states["fips"], states["aal"]["fixed"]["baseline"]["combined"]))
    r = pub.groupby("st").aal.sum()
    rel = pd.Series({k: r[k] / s_pub[k] - 1 for k in s_pub})
    print(f"published county values summed by state against published state values (baseline AAL): "
          f"largest difference {rel.abs().max() * 100:.3f}% (rounding{' and suppressed counties' if suppressed else ''})")
    print("counties, baseline, combined:")
    top_bottom(tab, cnames, abbr)


# ---------------------------------------------------------------------------------------------------- samples
def samples() -> None:
    out = path("outputs")
    long = pd.read_parquet(out / "zip_flood_risk_long.parquet")
    long = long[long.zip5.isin([z for z, _ in SAMPLE_ZIPS])]
    abbr = state_abbr()
    rps = return_periods()

    # losses at every return period, exactly as the product's platform builds them (scripts/11_build_platform.py)
    zl = ", ".join(f"'{z}'" for z, _ in SAMPLE_ZIPS)

    def by_return_period(rk: str) -> pd.DataFrame:
        src = (path("processed", rk, "zcta_rp") / "*.parquet").as_posix()
        return duckdb.execute(f"""
        WITH z AS (SELECT * FROM read_parquet('{src}') WHERE zcta IN ({zl})),
             f AS (SELECT * FROM z WHERE NOT ends_with(scenario_id, '_adapt')),
             a AS (SELECT huc8, zcta, peril, replace(scenario_id, '_adapt', '') AS sid, rp, loss_usd
                   FROM z WHERE ends_with(scenario_id, '_adapt'))
        SELECT f.zcta, f.peril, f.scenario_id, f.rp, sum(f.loss_usd) AS fixed,
               sum(coalesce(a.loss_usd, f.loss_usd)) AS raised
        FROM f LEFT JOIN a ON a.huc8 = f.huc8 AND a.zcta = f.zcta AND a.peril = f.peril AND a.sid = f.scenario_id
                         AND a.rp = f.rp
        GROUP BY ALL""").df()

    curves = {"": by_return_period("risk"), "_structure": by_return_period("risk_structure")}

    static = ["n_res_buildings", "n_housing_units", "value_struct_usd", "value_cont_usd", "value_total_usd",
              "value_struct_depr_usd", "pop_night", "n_bldg_defended", "n_bldg_postfirm"]
    metrics = ["aal_usd", "aal_ratio", "l100_usd", "l100_ratio", "l1000_usd", "l1000_ratio", "n_bldg_flooded_100yr",
               "pct_bldg_flooded_100yr"]
    zips, worst = [], 0.0
    for z, place in SAMPLE_ZIPS:
        d = long[long.zip5 == z]
        if d.empty:
            sys.exit(f"sample ZIP {z} is not in the product")
        b = d.iloc[0]
        rec = {"zip5": z, "place": place, "state_fips": b.state_fips, "state": abbr[b.state_fips]}
        for k in static:
            rec[k] = int(round(float(b[k])))
        for k in ("exposure_vintage", "price_level", "model_version"):
            rec[k] = str(b[k])
        for tag, zrp in curves.items():                    # "" = structure and contents, "_structure" = structure alone
            mk, ck = f"metrics{tag}", f"loss_by_return_period_usd{tag}"
            # the structure columns of the product, stored under the plain names so that the page can swap the records
            src_col = {k: (k.replace("_usd", "_struct_usd").replace("_ratio", "_struct_ratio")
                           if tag and k.split("_")[0] in MONEY else k) for k in metrics}
            rec[mk], rec[ck] = {}, {}
            for dlab, col in (("fixed-crest", "fixed"), ("raised-crest", "raised")):
                rec[mk][dlab], rec[ck][dlab] = {}, {}
                for s in SCEN:
                    rec[mk][dlab][s], rec[ck][dlab][s] = {}, {}
                    for p in PERILS:
                        row = d[(d.defence_scenario == dlab) & (d.scenario_id == s) & (d.peril == p)].iloc[0]
                        rec[mk][dlab][s][p] = {
                            k: (int(row[src_col[k]]) if k == "n_bldg_flooded_100yr" else
                                int(round(float(row[src_col[k]]))) if k.endswith("_usd") else float(f"{float(row[src_col[k]]):.6g}"))
                            for k in metrics}
                        c = zrp[(zrp.zcta == z) & (zrp.scenario_id == s) & (zrp.peril == p)].set_index("rp")[col]
                        c = c.reindex(rps).fillna(0.0)
                        rec[ck][dlab][s][p] = [int(round(v)) for v in c]
                        for rp, key in ((100, "l100_usd"), (1000, "l1000_usd")):   # the curve must pass through the table
                            ref = float(row[src_col[key]])
                            worst = max(worst, abs(float(c[rp]) - ref) / ref if ref else abs(float(c[rp])))
        zips.append(rec)
    if worst > 1e-6:
        sys.exit(f"losses by return period do not match the ZIP table (relative difference {worst:.2e})")

    dd = pd.read_csv(FLOOD / "docs" / "data_dictionary.csv").fillna("")
    fields = {r.field: {"description": r.description, "unit": r.unit} for r in dd.itertuples()}
    fields["place"] = {"description": "Place name shown on the site (not a product field)", "unit": ""}
    fields["state"] = {"description": "Postal abbreviation of state_fips (not a product field)", "unit": ""}
    fields["loss_by_return_period_usd"] = {
        "description": "Sum over the ZIP's residential buildings of the loss in each building's own 1-in-T-year flood, "
                       "for every return period of the model (the loss-exceedance curve of the product's platform; "
                       "l100_usd and l1000_usd are its values at 100 and 1,000 years)", "unit": "USD"}
    obj = {
        "meta": {
            "product": settings()["project"]["name"], "model_version": settings()["project"]["version"],
            "note": "The full product record of six sample ZIP codes. Field names, units and scenario names are those "
                    "of the ZIP product (zip_flood_risk_long); money is in whole US dollars and counts are whole numbers.",
            "layout": "metrics and loss_by_return_period_usd are nested as defence_scenario -> scenario_id -> peril; "
                      "metrics_structure and loss_by_return_period_usd_structure hold the same fields for the structure "
                      "alone (contents left out), with ratios to the structure replacement value",
            "defence_scenarios": ["fixed-crest", "raised-crest"],
            "scenarios": [{"id": k, "label": v["label"], "ssp": v["ssp"] or "present", "year": int(v["year"])}
                          for k, v in SCEN.items()],
            "perils": PERILS, "return_periods": rps, "fields": fields,
        },
        "zips": zips,
    }
    dump(obj, "samples.json")
    print(f"samples: {len(zips)} ZIP codes; losses by return period match l100_usd and l1000_usd "
          f"(largest relative difference {worst:.1e})")
    for r in zips:
        m = r["metrics"]["fixed-crest"]["baseline"]["combined"]
        print(f"    {r['zip5']} {r['place']}: {r['n_res_buildings']:,} structures, AAL ${m['aal_usd'] / 1e6:.2f}M, "
              f"{m['aal_ratio'] * 1e4:.1f} bp")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    states_counties()
    states_counties(structure=True)
    samples()


if __name__ == "__main__":
    main()
