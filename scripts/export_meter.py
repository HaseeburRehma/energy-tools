"""Export three demo meters (BDG2, cleaned file) and Python reference flags (run with the meter project's venv)."""
import json, os, sys
P = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "Meter_Data_Quality_Project"))
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, P)
import mdq  # changes into the meter project folder
from extension import profile_scores, windows
import numpy as np, pandas as pd

cl = pd.read_csv("data/electricity_cleaned.csv", index_col=0, parse_dates=True)
DEMO = ["Eagle_education_Norah", "Hog_office_Gustavo", "Lamb_education_Hubert"]
RP = {"zero_min": 1, "stuck_min": 6, "spike_k": 8}
demo, ref = {}, {}
idx16, idx17 = cl.loc["2016"].index, cl.loc["2017"].index
for mtr in DEMO:
    y = cl[mtr].to_numpy(float)
    demo[mtr] = [None if np.isnan(v) else round(float(v), 4) for v in y]
    y16, y17 = cl.loc[idx16, mtr].to_numpy(float), cl.loc[idx17, mtr].to_numpy(float)
    y16r = np.array([np.nan if v is None else v for v in demo[mtr][:len(idx16)]])
    y17r = np.array([np.nan if v is None else v for v in demo[mtr][len(idx16):]])
    sd = float(np.nanstd(y16r))
    r = mdq.rule_reasons(y17r, sd, RP)
    pz = profile_scores(y16r, idx16, idx17, [y17r])[0]
    _, pa = windows(pz)
    ref[mtr] = {"sd": sd, **{k: np.flatnonzero(v).tolist() for k, v in r.items()},
                "profile_point": np.flatnonzero(~np.isnan(y17r) & (np.abs(pz) > 5)).tolist(),
                "profile_window": np.flatnonzero(~np.isnan(y17r) & (np.nan_to_num(pa) > 6)).tolist(),
                "pz_sample": [None if np.isnan(v) else round(float(v), 6) for v in pz[:500]]}
json.dump({"source": "Building Data Genome 2 (Miller et al. 2020), electricity_cleaned.csv, CC BY 4.0",
           "start": str(cl.index[0]), "hours": len(cl), "meters": demo},
          open(f"{OUT}/public/data/meter_demo.json", "w"), separators=(",", ":"))
json.dump({"rules": RP, "ref": ref}, open(f"{OUT}/tests/fixtures/meter_parity.json", "w"), separators=(",", ":"))
print({k: {kk: len(v) for kk, v in r.items() if isinstance(v, list)} for k, r in ref.items()})
