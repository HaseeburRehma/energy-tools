"""Export the household demo data and Python reference results (run with Smart_Energy_Project's venv)."""
import json, math, os, sys
P = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "Smart_Energy_Project"))
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, P)
import analysis as A
import pandas as pd

daily, _ = A.load_daily()
cols = ["total", "kitchen", "laundry", "heater_ac", "other"]
rows = [[d.date().isoformat()] + [None if pd.isna(r[c]) else round(float(r[c]), 4) for c in cols] for d, r in daily.iterrows()]
json.dump({"source": "UCI Individual household electric power consumption (dataset 235), CC BY 4.0; daily totals computed as in household-energy-forecast",
           "columns": ["date"] + cols, "rows": rows}, open(f"{OUT}/public/data/household_demo.json", "w"), separators=(",", ":"))
T = pd.read_csv(f"{P}/results/test_predictions.csv", parse_dates=["date"])
C = T.dropna(subset=["same_day_last_week", "last_7_day_average"])
json.dump({"test_days": [d.date().isoformat() for d in C["date"]],
           "mean7": C["last_7_day_average"].round(2).tolist(), "lag7": C["same_day_last_week"].round(2).tolist(),
           "mae_7day": round(float((C.last_7_day_average - C.actual).abs().mean()), 2),
           "mae_lag7": round(float((C.same_day_last_week - C.actual).abs().mean()), 2)},
          open(f"{OUT}/tests/fixtures/household_parity.json", "w"))
print(len(rows), "days;", len(C), "test days")
