"""Export solar inputs (PV, feeder schedule, defaults) and Python reference results (standard library only)."""
import json, os, sys
P = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "Solar_Battery_Project"))
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, P)
import simulate as m
import feeders as F
import schedule_rule as S

os.makedirs(f"{OUT}/public/data/solar", exist_ok=True)
for y in m.YEARS:
    json.dump([round(x, 5) for x in m.read_pv(y)], open(f"{OUT}/public/data/solar/pv_{y}.json", "w"), separators=(",", ":"))
fs = F.read_schedule(F.XLSX)
json.dump([{"grid": f["grid"], "feeder": f["feeder"], "code": f["code"], "hours": {str(k): v for k, v in f["hours"].items()}} for f in fs],
          open(f"{OUT}/public/data/solar/feeders.json", "w"), separators=(",", ":"))
m.load_inputs()
base = dict(m.cfg)
base.update(F.SOURCED)
json.dump({"inputs": base, "ups_charger_pkr": F.UPS_CHARGER_PKR, "night": F.NIGHT, "lookahead": S.LOOKAHEAD},
          open(f"{OUT}/public/data/solar/defaults.json", "w"), indent=1)

# reference results: every set-up of schedule_rule.py on a few schedules and years, plus the main sizing grid
cases = []
for year in (2019, 2023):
    for hrs in ([3, 9, 15, 21], [9, 21], [], [18, 19, 20, 21, 22, 23]):
        S.setup_inputs()
        pv, load = m.read_pv(year), m.build_load(year)
        dark, res = S.run(pv, load, hrs)
        for name, (cov, bill, capex, days) in res.items():
            cases.append({"year": year, "outage": hrs, "setup": name, "covered": cov, "bill": bill, "capex": capex,
                          "days_unserved": days, "dark_bill": dark})
m.load_inputs()
grid = []
for year in (2019,):
    pv, load = m.read_pv(year), m.build_load(year)
    for p in (0, 3, 6):
        for b in (0, 5, 15):
            st = {}
            cov, bought, sold, bill, capex = m.simulate(pv, load, p, b, stats=st)
            grid.append({"year": year, "panel": p, "battery": b, "covered": cov, "bought": bought, "sold": sold,
                         "bill": bill, "capex": capex, "days_unserved": st["days_with_unserved"]})
example_inputs = dict(m.cfg)
json.dump({"setups": S.SETUPS | {}, "cases": cases, "flat_grid": grid, "flat_inputs": example_inputs},
          open(f"{OUT}/tests/fixtures/solar_parity.json", "w"), default=list)
print(len(fs), "feeders;", len(cases), "cases;", len(grid), "grid rows")
