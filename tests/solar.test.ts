import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { buildLoad, runSetups, simulate, roundHalfEven, outageNeed, cashFlows, npv, type Inputs } from "../src/lib/solar/model";

const fx = JSON.parse(fs.readFileSync("tests/fixtures/solar_parity.json", "utf8"));
const defaults = JSON.parse(fs.readFileSync("public/data/solar/defaults.json", "utf8"));
const pv = (y: number): number[] => JSON.parse(fs.readFileSync(`public/data/solar/pv_${y}.json`, "utf8"));

describe("solar model matches the Python study", () => {
  it("every set-up, schedule and year of schedule_rule.py", () => {
    const c: Inputs = defaults.inputs;
    const groups = new Map<string, typeof fx.cases>();
    for (const k of fx.cases) {
      const key = `${k.year}|${k.outage.join(",")}`;
      groups.set(key, [...(groups.get(key) ?? []), k]);
    }
    let n = 0;
    for (const [key, cases] of groups) {
      const [year, hrs] = key.split("|");
      const outage = new Set(hrs ? hrs.split(",").map(Number) : []);
      const { dark, results } = runSetups(c, pv(+year), buildLoad(c, +year, outage), outage);
      expect(dark).toBeCloseTo(cases[0].dark_bill, 2);
      for (const k of cases) {
        const r = results.find((x) => x.name === k.setup.replace(/\./g, "_"))!;
        expect(r, k.setup).toBeDefined();
        expect(r.covered).toBeCloseTo(k.covered, 6);
        expect(r.bill).toBeCloseTo(k.bill, 2);
        expect(r.capex).toBeCloseTo(k.capex, 6);
        expect(r.daysUnserved).toBe(k.days_unserved);
        n++;
      }
    }
    expect(n).toBe(64);
  });

  it("the example home's sizing grid (flat tariff)", () => {
    const c: Inputs = fx.flat_inputs;
    const outage = new Set<number>(fx.flat_inputs.outage_hours);
    const load = buildLoad(c, 2019, outage);
    const rule = { reserve: fx.flat_inputs.battery_reserve_fraction, gridKw: fx.flat_inputs.grid_charge_kw, gridHours: fx.flat_inputs.grid_charge_hours };
    for (const g of fx.flat_grid) {
      const r = simulate(c, pv(2019), load, outage, rule, g.panel, g.battery);
      expect(r.covered).toBeCloseTo(g.covered, 9);
      expect(r.bought).toBeCloseTo(g.bought, 6);
      expect(r.sold).toBeCloseTo(g.sold, 6);
      expect(r.bill).toBeCloseTo(g.bill, 4);
      expect(r.daysUnserved).toBe(g.days_unserved);
    }
  });
});

describe("pieces", () => {
  it("rounds halves to even like Python", () => {
    expect([0.5, 1.5, 2.5, 300.4, 300.5, 301.5].map(roundHalfEven)).toEqual([0, 2, 2, 300, 300, 302]);
  });
  it("forecasts the next outage block from the day before", () => {
    const c = { inverter_kw: 5 } as Inputs;
    const load = Array.from({ length: 48 }, (_, t) => t / 10);
    const out = new Set([20, 21]);
    expect(outageNeed(c, load, out, 42, 3)).toBeCloseTo(4.1);
    expect(outageNeed(c, load, out, 36, 3)).toBe(0);
  });
  it("cash flows and NPV", () => {
    const f = cashFlows(100000, 20000, 5);
    expect(f.length).toBe(26);
    expect(npv(cashFlows(100000, 20000, 0), 0)).toBeCloseTo(cashFlows(100000, 20000, 0).reduce((a, b) => a + b, 0));
    expect(cashFlows(100000, 20000, 0)[10] - f[10]).toBeCloseTo(5 * 55000);
  });
});
