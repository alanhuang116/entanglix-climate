"""Build src/data/home.json: the headline figures, sample tables and validation series shown on the home page.

Every number comes from a finished product output; nothing is typed in by hand.

Inputs (override with environment variables):
  ECI_FLOOD          the US residential flood product       (data/outputs, data/raw/ddf, src/)
  ECI_FLOODTWIN      FloodTwin web folder                    (data/validation.json)
  HURRICANEVULN_DIR  HurricaneVuln project                   (web/bundle.json)
  WILDFIREVULN_DIR   WildfireVuln project                    (web/bundle.json)

Only aggregates leave this script: national and state totals, a handful of sample ZIP codes, published
validation tables and one public depth-damage curve.

Usage:  python tools/build_home_data.py
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
# defaults: the four source projects checked out next to this one
FLOOD = Path(os.environ.get("ECI_FLOOD", ROOT.parent / "flood-risk-atlas"))
FLOODTWIN = Path(os.environ.get("ECI_FLOODTWIN", ROOT.parent / "floodtwin" / "web"))
HURRICANE = Path(os.environ.get("HURRICANEVULN_DIR", ROOT.parent / "hurricanevuln"))
WILDFIRE = Path(os.environ.get("WILDFIREVULN_DIR", ROOT.parent / "wildfirevuln"))

SCEN = [("baseline", "Present", 2020), ("ssp245_2030", "SSP2-4.5", 2030), ("ssp585_2030", "SSP5-8.5", 2030),
        ("ssp245_2060", "SSP2-4.5", 2060), ("ssp585_2060", "SSP5-8.5", 2060)]
# sample ZIP codes for the lender table: (ZIP, place shown on the site)
SAMPLE_ZIPS = [("77096", "Houston, TX"), ("33931", "Fort Myers Beach, FL"), ("70380", "Morgan City, LA"),
               ("29401", "Charleston, SC"), ("11694", "Rockaway, NY"), ("07030", "Hoboken, NJ")]
STATE_NAMES = {"TX": "Texas", "NY": "New York", "FL": "Florida", "LA": "Louisiana", "NC": "North Carolina",
               "MO": "Missouri", "VA": "Virginia", "CA": "California", "MS": "Mississippi", "AL": "Alabama",
               "PA": "Pennsylvania", "NJ": "New Jersey", "GA": "Georgia", "SC": "South Carolina", "IL": "Illinois",
               "OH": "Ohio", "TN": "Tennessee", "KY": "Kentucky", "WV": "West Virginia", "OK": "Oklahoma"}


def r(x: float, n: int = 3) -> float:
    return float(np.round(float(x), n))


def flood() -> dict:
    out = FLOOD / "data" / "outputs"
    nat = pd.read_csv(out / "summary_national.csv")
    comb = nat[nat.peril == "combined"].set_index(["defence_scenario", "scenario_id"])
    base = comb.loc[("fixed-crest", "baseline")]
    scen = []
    for sid, lab, yr in SCEN:
        f, a = comb.loc[("fixed-crest", sid)], comb.loc[("raised-crest", sid)]
        scen.append({"id": sid, "ssp": lab, "year": yr, "aal_bn": r(f.aal_usd / 1e9, 2), "l100_bn": r(f.l100_usd / 1e9, 1),
                     "aal_raised_bn": r(a.aal_usd / 1e9, 2), "chg": r(f.aal_usd / base.aal_usd - 1, 3),
                     "chg_raised": r(a.aal_usd / base.aal_usd - 1, 3)})
    by_peril = {p: r(nat[(nat.peril == p) & (nat.scenario_id == "baseline") &
                         (nat.defence_scenario == "fixed-crest")].aal_usd.iloc[0] / 1e9, 2)
                for p in ("fluvial", "pluvial", "coastal")}
    long = pd.read_parquet(out / "zip_flood_risk_long.parquet",
                           columns=["zip5", "defence_scenario", "scenario_id", "peril", "state_fips", "n_res_buildings",
                                    "value_total_usd", "aal_usd", "aal_ratio", "l100_usd", "l100_ratio"])
    long = long[long.peril == "combined"]
    raised = long[long.defence_scenario == "raised-crest"]
    long = long[long.defence_scenario == "fixed-crest"]
    n_zip = int(long.zip5.nunique())

    st = pd.read_csv(out / "summary_state.csv", dtype={"state_fips": str})
    st = st[(st.peril == "combined") & (st.defence_scenario == "fixed-crest")]
    abbr = pd.read_csv(out / "validation" / "nfip_state_factors.csv", dtype={"state_fips": str})[["state_fips", "abbr"]]
    piv = st.pivot(index="state_fips", columns="scenario_id", values="aal_usd")
    val = st[st.scenario_id == "baseline"].set_index("state_fips").value_total_usd
    piv = piv.join(abbr.set_index("state_fips")).dropna(subset=["abbr"]).sort_values("baseline", ascending=False)
    states = [{"abbr": row.abbr, "name": STATE_NAMES.get(row.abbr, row.abbr), "aal_musd": r(row.baseline / 1e6, 0),
               "aal_2060_245_musd": r(row.ssp245_2060 / 1e6, 0), "aal_2060_585_musd": r(row.ssp585_2060 / 1e6, 0),
               "aal_ratio_bp": r(row.baseline / val[fips] * 1e4, 2)}
              for fips, row in piv.head(10).iterrows()]

    zips = []
    for z, place in SAMPLE_ZIPS:
        d = long[long.zip5 == z].set_index("scenario_id")
        if d.empty:
            print(f"sample ZIP {z} not in the product, skipped", file=sys.stderr)
            continue
        b = d.loc["baseline"]
        zips.append({"zip": z, "place": place, "n_bldg": int(b.n_res_buildings), "value_musd": r(b.value_total_usd / 1e6, 0),
                     "aal_kusd": r(b.aal_usd / 1e3, 0), "aal_ratio_bp": r(b.aal_ratio * 1e4, 1),
                     "l100_ratio_pct": r(b.l100_ratio * 100, 1),
                     "chg_2060_245": r(d.loc["ssp245_2060"].aal_usd / b.aal_usd - 1, 3),
                     "chg_2060_585": r(d.loc["ssp585_2060"].aal_usd / b.aal_usd - 1, 3),
                     "chg_2060_585_raised": r(raised[(raised.zip5 == z) & (raised.scenario_id == "ssp585_2060")]
                                              .aal_usd.iloc[0] / b.aal_usd - 1, 3)})

    # modelled vs NFIP claims by state, with the state calibration factors applied
    f = pd.read_csv(out / "validation" / "nfip_state_factors.csv", dtype={"state_fips": str}).fillna(0.0)
    f["model"] = f.model_inland_musd * f.c_inland + f.model_coastal_musd * f.c_coastal
    f["model_nat"] = f.model_inland_musd + f.model_coastal_musd
    f["claims"] = f.claims_inland_musd + f.claims_coastal_musd
    f = f[(f.claims > 0) & (f.model > 0)]
    ratio, ratio_nat = f.model / f.claims, f.model_nat / f.claims
    nfip = {"states": [{"abbr": a, "model": r(m, 2), "claims": r(c, 2)} for a, m, c in zip(f.abbr, f.model, f.claims)],
            "n": int(len(f)), "within2": int(((ratio >= 0.5) & (ratio <= 2)).sum()),
            "within2_national_only": int(((ratio_nat >= 0.5) & (ratio_nat <= 2)).sum()),
            "unit": "US$ million per year, insured-equivalent"}
    best = json.loads((out / "validation" / "nfip_calibration.json").read_text())["best"]
    cal = {"ratio_all": r(best["all_ratio"], 3), "ratio_heldout": r(best["valid_ratio"], 3),
           "spearman": r(best["all_spearman"], 3), "n_counties": int(best["all_n_county"])}

    sys.path.insert(0, str(FLOOD / "src"))
    from floodrisk.vulnerability.ddf import DamageFunctions
    df = DamageFunctions(FLOOD / "data" / "raw" / "ddf" / "usace" / "occtypes.json", FLOOD / "data" / "raw" / "ddf" / "hazus_fast")
    x = np.arange(-1.0, 12.01, 0.5)
    cs, cc = df.curves[("RES1-1SNB", "structure", "riverine")], df.curves[("RES1-1SNB", "contents", "riverine")]
    ddf = {"label": "One-storey home, no basement", "source": "USACE EGM 01-03 (fresh water)",
           "x_ft": [r(v, 1) for v in x], "structure": [r(v, 4) for v in np.interp(x, cs.x, cs.y)],
           "contents": [r(v, 4) for v in np.interp(x, cc.x, cc.y)]}

    return {"n_bldg": int(base.n_res_buildings), "n_zip": n_zip, "value_tn": r(base.value_total_usd / 1e12, 1),
            "aal_bn": r(base.aal_usd / 1e9, 2), "aal_ratio_bp": r(base.aal_ratio * 1e4, 2), "by_peril_bn": by_peril,
            "scenarios": scen, "states": states, "zips": zips, "nfip": nfip, "calibration": cal, "ddf": ddf}


def floodtwin() -> dict:
    v = json.loads((FLOODTWIN / "data" / "validation.json").read_text())
    return {"event": v["event"], "grid_m": v["grid_m"],
            "hwm": [{"site": h["site"], "obs": r(h["obs"], 2), "model": r(h["corrected"], 2), "role": h.get("role", "")}
                    for h in v["hwm"]],
            "stats": v["stats"]}


def hurricane() -> dict:
    b = json.loads((HURRICANE / "web" / "bundle.json").read_text())
    s = [{"storm": x["storm"], "n": int(x["n"]), "obs": r(x["obs_mean"], 0), "pred": r(x["pred_mean"], 0),
          "lo": r(x["lo80"], 0), "hi": r(x["hi80"], 0)} for x in b["storm_intervals"]]
    return {"storms": s, "n": len(s), "inside": int(sum(x["lo"] <= x["obs"] <= x["hi"] for x in s)),
            "n_buildings": b["meta"]["n_buildings"], "n_households": b["meta"]["n_households"],
            "unit": "FEMA-verified loss per inspected home, US$"}


def wildfire() -> dict:
    b = json.loads((WILDFIRE / "web" / "bundle.json").read_text())
    f = [{"event": x["event"], "n": int(x["n"]), "obs": r(x["rate"], 4), "pred": r(x["pred"], 4), "lo": r(x["lo80"], 4),
          "hi": r(x["hi80"], 4)} for x in b["bench"]["intervals"]]
    credits = [{"field": c["field_name"], "level": c["value_name"], "reference": c["reference"],
                "odds_ratio": r(c["odds_ratio"], 2), "grade": c["grade"], "n": int(c["n_level"])}
               for c in b["credits"]["rows"]]
    return {"fires": f, "n": len(f), "inside": int(sum(x["lo"] <= x["obs"] <= x["hi"] for x in f)),
            "n_structures": b["meta"]["n_structures"], "n_fires": b["meta"]["n_fires"], "years": b["meta"]["years"],
            "credits": credits, "n_supported": int(sum(c["grade"] == "supported" for c in credits)),
            "unit": "share of inspected structures destroyed"}


def main() -> None:
    data = {"flood": flood(), "floodtwin": floodtwin(), "hurricane": hurricane(), "wildfire": wildfire()}
    dst = ROOT / "src" / "data" / "home.json"
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    fl = data["flood"]
    print(f"flood: {fl['n_bldg']:,} buildings, {fl['n_zip']:,} ZIPs, AAL ${fl['aal_bn']} bn; "
          f"NFIP states within 2x: {fl['nfip']['within2']}/{fl['nfip']['n']} (national only {fl['nfip']['within2_national_only']})")
    print("sample ZIPs:", [(z["zip"], z["aal_ratio_bp"], z["chg_2060_585"]) for z in fl["zips"]])
    print(f"hurricane: {data['hurricane']['inside']}/{data['hurricane']['n']} storms inside 80%; "
          f"wildfire: {data['wildfire']['inside']}/{data['wildfire']['n']} fires inside 80%, "
          f"{data['wildfire']['n_supported']}/{len(data['wildfire']['credits'])} credits supported")
    print(f"wrote {dst} ({dst.stat().st_size / 1e3:.1f} KB)")


if __name__ == "__main__":
    main()
