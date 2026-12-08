import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { ruleReasons, rollingMedian, clockChange, reasons, stretches, hourlyFromCsv, nanstd } from "../src/lib/meter/model";

const fx = JSON.parse(fs.readFileSync("tests/fixtures/meter_parity.json", "utf8"));
const demo = JSON.parse(fs.readFileSync("public/data/meter_demo.json", "utf8"));
const H16 = 8784;
const idx = (m: Uint8Array) => Array.from(m).flatMap((v, i) => (v ? [i] : []));

describe("meter rules match the study exactly", () => {
  for (const name of Object.keys(fx.ref)) {
    it(name, () => {
      const all = Float64Array.from(demo.meters[name], (v: number | null) => (v === null ? NaN : v));
      const y17 = all.slice(H16);
      const ref = fx.ref[name];
      expect(nanstd(all.slice(0, H16))).toBeCloseTo(ref.sd, 9);
      const r = ruleReasons(y17, ref.sd, fx.rules);
      for (const k of ["negative", "zero_run", "stuck", "spike"] as const) expect(idx(r[k]), k).toEqual(ref[k]);
    });
  }
});

describe("pieces", () => {
  it("rolling median skips gaps like pandas", () => {
    const x = [1, NaN, 3, 4, 100, 6, 7];
    expect(Array.from(rollingMedian(x, 3, 2))).toEqual([NaN, 2, 3.5, 4, 6, 7, 6.5]);
    expect(Number.isNaN(rollingMedian([NaN, 1, NaN], 3, 2)[1])).toBe(true);
  });
  it("knows the clock-change nights of any year", () => {
    expect(clockChange(Date.UTC(2017, 10, 5, 2))).toBe("US clocks went back");
    expect(clockChange(Date.UTC(2024, 2, 31, 2))).toBe("European clocks went forward");
    expect(clockChange(Date.UTC(2025, 9, 26, 3))).toBe("European clocks went back");
    expect(clockChange(Date.UTC(2025, 2, 9, 1))).toBe("US clocks went forward");
    expect(clockChange(Date.UTC(2025, 2, 9, 9))).toBeNull();
    expect(clockChange(Date.UTC(2025, 2, 10, 2))).toBeNull();
  });
  it("finds injected faults on a clean demo meter and says why", () => {
    const y = Float64Array.from(demo.meters.Eagle_education_Norah, (v: number | null) => (v === null ? NaN : v)).slice(H16);
    y.fill(0, 3000, 3010);
    y[5000] = y[5000] + 2000;
    y.fill(y[6000], 6000, 6030); // 30 frozen hours (the tool flags 12 or more)
    const { masks, pred } = reasons(y, nanstd(y));
    const st = stretches(masks, y, pred, Date.UTC(2017, 0, 1));
    const at = (t: number) => st.find((s) => s.start <= t && t < s.end);
    expect(at(3005)?.main).toBe("zero_run");
    expect(at(5000)?.checks.spike).toBe(1);
    expect(at(6010)?.main).toBe("stuck");
    expect(at(6010)?.text).toMatch(/stayed at about/);
  });
  it("the Gustavo level change is flagged only while the 8-week reference catches up", () => {
    const y = Float64Array.from(demo.meters.Hog_office_Gustavo, (v: number | null) => (v === null ? NaN : v));
    const { masks } = reasons(y, nanstd(y));
    const day17 = idx(masks.far_from_expected_day).filter((i) => i >= H16).length;
    expect(day17).toBeLessThan(8760 * 0.05);
  });
});

describe("upload", () => {
  it("adds 15-minute kWh into hours and averages kW", () => {
    const rows = ["timestamp,kWh"];
    for (let q = 0; q < 8; q++) rows.push(`2024-05-01 0${q >> 2}:${String((q % 4) * 15).padStart(2, "0")},1.5`);
    const a = hourlyFromCsv(rows.join("\n"), { units: "kwh" });
    expect(Array.from(a.y)).toEqual([6, 6]);
    const b = hourlyFromCsv(rows.join("\n"), { units: "kw" });
    expect(Array.from(b.y)).toEqual([1.5, 1.5]);
  });
  it("a missing hour stays missing, and a doubled clock-back hour adds up", () => {
    const a = hourlyFromCsv("t,v\n2024-01-01 00:00,1\n2024-01-01 02:00,1\n2024-01-01 02:00,1\n2024-01-01 03:00,1\n2024-01-01 04:00,1", { units: "kwh" });
    expect(a.y.length).toBe(5);
    expect(Number.isNaN(a.y[1])).toBe(true);
    expect(a.y[2]).toBe(2);
  });
  it("rejects daily data", () => {
    expect(() => hourlyFromCsv("d,v\n2024-01-01,1\n2024-01-02,2\n2024-01-03,3", { units: "kwh" })).toThrow(/further apart/);
  });
});
