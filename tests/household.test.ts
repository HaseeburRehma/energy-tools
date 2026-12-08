import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { analyse, daysFromCsv, mean7, lag7, quantile, type Day } from "../src/lib/household/model";

const fx = JSON.parse(fs.readFileSync("tests/fixtures/household_parity.json", "utf8"));
const demo = JSON.parse(fs.readFileSync("public/data/household_demo.json", "utf8"));
const days: Day[] = demo.rows.map((r: (string | number | null)[]) => ({
  date: r[0] as string, total: r[1] ?? NaN,
  parts: { kitchen: r[2] ?? NaN, laundry: r[3] ?? NaN, heater_ac: r[4] ?? NaN, other: r[5] ?? NaN },
}));

describe("household tool matches the study", () => {
  it("7-day average and same-day-last-week on the 2010 test days", () => {
    const t = days.map((d) => d.total);
    const m7 = mean7(t), l7 = lag7(t);
    const at = new Map(days.map((d, i) => [d.date, i]));
    let e7 = 0, el = 0;
    fx.test_days.forEach((d: string, j: number) => {
      const i = at.get(d)!;
      expect(Math.abs(m7[i] - fx.mean7[j])).toBeLessThanOrEqual(0.0051);
      expect(Math.abs(l7[i] - fx.lag7[j])).toBeLessThanOrEqual(0.0051);
      e7 += Math.abs(m7[i] - t[i]); el += Math.abs(l7[i] - t[i]);
    });
    expect(+(e7 / fx.test_days.length).toFixed(2)).toBe(fx.mae_7day);
    expect(+(el / fx.test_days.length).toFixed(2)).toBe(fx.mae_lag7);
  });

  it("the range uses only earlier days and covers about 90%", () => {
    const r = analyse(days);
    const scored = r.filter((d) => !Number.isNaN(d.low) && !Number.isNaN(d.total));
    const inside = scored.filter((d) => d.total >= d.low && d.total <= d.high).length / scored.length;
    expect(inside).toBeGreaterThan(0.85);
    expect(inside).toBeLessThan(0.95);
    // changing a later day must not change an earlier day's range
    const later = days.map((d, i) => (i > 900 ? { ...d, total: d.total * 3 } : d));
    expect(analyse(later)[900].high).toBe(r[900].high);
    const flagged = r.filter((d) => d.flag);
    expect(flagged.some((d) => d.explanation && d.explanation.part !== "none")).toBe(true);
  });
});

describe("upload", () => {
  it("adds up 15-minute kWh readings into days, scales a slightly short day and drops a short one", () => {
    const rows = ["time;kWh"];
    for (let d = 1; d <= 3; d++)
      for (let q = 0; q < 96; q++) {
        if (d === 2 && q < 5) continue; // 95% coverage
        if (d === 3 && q < 20) continue; // 79% coverage
        rows.push(`0${d}.02.2024 ${String(q >> 2).padStart(2, "0")}:${String((q % 4) * 15).padStart(2, "0")};0,25`);
      }
    const { days: ds, note } = daysFromCsv(rows.join("\n"), { units: "kwh" });
    expect(ds.map((d) => d.date)).toEqual(["2024-02-01", "2024-02-02", "2024-02-03"]);
    expect(ds[0].total).toBeCloseTo(24);
    expect(ds[1].total).toBeCloseTo(24);
    expect(Number.isNaN(ds[2].total)).toBe(true);
    expect(note.join(" ")).toMatch(/1 days had less than 90%/);
  });
  it("power in kW becomes energy", () => {
    const rows = ["2024-01-01 00:00,2", "2024-01-01 12:00,2", "2024-01-02 00:00,2", "2024-01-02 12:00,2"];
    const { days: ds } = daysFromCsv(rows.join("\n"), { units: "kw" });
    expect(ds[0].total).toBeCloseTo(48);
  });
  it("rejects files without dates or numbers", () => {
    expect(() => daysFromCsv("a,b\nx,y\nz,w", { units: "kwh" })).toThrow(/date/);
    expect(() => daysFromCsv("", { units: "kwh" })).toThrow(/empty/);
    expect(() => daysFromCsv("date,v\n2024-01-01,x\n2024-01-02,y", { units: "kwh" })).toThrow(/numbers/);
  });
  it("quantile is NumPy's linear one", () => {
    expect(quantile([1, 2, 3, 4], 0.05)).toBeCloseTo(1.15);
  });
});

describe("wording", () => {
  it("names the reading interval and warns about implausible units", async () => {
    const { every } = await import("../src/lib/csv/parse");
    expect([60000, 900000, 3600000, 7200000].map(every)).toEqual(["minute", "15 minutes", "hour", "2 hours"]);
    const rows = ["t,v"];
    for (let h = 0; h < 48; h++) rows.push(`2024-01-0${1 + (h >> 4 >> 1)} ${String(h % 24).padStart(2, "0")}:00,500`);
    const { note } = daysFromCsv(rows.join("\n"), { units: "kwh" });
    expect(note.join(" ")).toMatch(/a lot for one home/);
  });
});
