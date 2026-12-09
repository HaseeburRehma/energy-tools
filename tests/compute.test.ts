// The worker jobs give the same answers the live site showed before the calculations moved into a worker.
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { householdCsv, householdDays, meterCsv, meterSeries, solar, YEARS } from "../src/lib/compute";
import { LOOKAHEAD, type Inputs } from "../src/lib/solar/model";
import type { Day } from "../src/lib/household/model";

const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const ALL_DAY = Array.from({ length: 24 }, (_, h) => h);

describe("solar job", () => {
  const d = read("public/data/solar/defaults.json");
  const pv = Object.fromEntries(YEARS.map((y) => [y, read(`public/data/solar/pv_${y}.json`)]));
  const inputs: Inputs = { ...d.inputs, bills_are: "demand", sanctioned_load_kw: 4, protected_allowed: false, metering: "net_billing", net_metering_excess_pkr_per_kwh: 25.32, export_pkr_per_kwh: 10, panel_pkr_per_kw: 165000, battery_pkr_per_kwh: 55000 };
  const custom = { panel: 4, battery: 5, rule: { reserve: 0, gridKw: 1, gridHours: ALL_DAY, lookahead: LOOKAHEAD } };
  const out = solar({ inputs, pv, outage: [3, 9, 15, 21], custom, now: "none", rate: 0.1 });
  const row = (n: string) => out.rows.find((r) => r.name === n)!;

  it("matches the deployed site's example result", () => {
    expect(out.best).toBe("solar_3kW_no_battery");
    expect(out.cheapest).toBe("ups_only_2_5kWh");
    expect(Math.round(row("solar_3kW_no_battery").npv)).toBe(216111);
    expect(Math.round(row("solar_3kW_no_battery").saving)).toBe(86749);
    expect(row("solar_3kW_no_battery").payback).toBe(10);
    expect(Math.round(row("ups_only_2_5kWh").npv)).toBe(-653520);
    expect(Math.round(row("custom").npv)).toBe(9881);
    expect(row("custom").payback).toBe(25);
    expect(Math.round(row("custom").capex)).toBe(935000);
    expect(out.rows.map((r) => r.name)).not.toContain("ups_kept_plus_solar_3kW_on_in_outages");
  });

  it("a home with a UPS compares against the UPS bill and hides the UPS-only option", () => {
    const u = solar({ inputs, pv, outage: [3, 9, 15, 21], custom: null, now: "ups", rate: 0.1 });
    expect(u.rows.map((r) => r.name)).not.toContain("ups_only_2_5kWh");
    expect(u.rows.map((r) => r.name)).toContain("ups_kept_plus_solar_3kW_on_in_outages");
    expect(u.baseCovered).toBeCloseTo(1, 3);
  });

  it("with no load-shedding everything covers 100%", () => {
    const n = solar({ inputs, pv, outage: [], custom: null, now: "none", rate: 0.1 });
    for (const r of n.rows) expect(r.covered).toBe(1);
  });
});

describe("household jobs", () => {
  it("example home gives the deployed site's numbers", () => {
    const d = read("public/data/household_demo.json");
    const days: Day[] = d.rows.map((x: (string | number | null)[]) => ({ date: x[0], total: x[1] ?? NaN, parts: { kitchen: x[2] ?? NaN, laundry: x[3] ?? NaN, heater_ac: x[4] ?? NaN, other: x[5] ?? NaN } }));
    const { res } = householdDays({ days });
    const known = res.filter((r) => !Number.isNaN(r.total));
    const flagged = res.filter((r) => r.flag);
    expect(known.length).toBe(1418);
    expect(flagged.length).toBe(79);
    expect(flagged.filter((r) => r.flag === "high").length).toBe(40);
  });
  it("CSV job returns days, notes and the numeric columns", () => {
    const rows = ["date;kwh;temp"];
    for (let i = 0; i < 120; i++) rows.push(`${new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)};${(10 + (i % 7)).toString().replace(".", ",")};${i % 20}`);
    const o = householdCsv({ text: rows.join("\n"), units: "kwh" });
    expect(o.cols.map((c) => c.name)).toEqual(["kwh", "temp"]);
    expect(o.res.length).toBe(120);
    const t = householdCsv({ text: rows.join("\n"), col: 2, units: "kwh" });
    expect(t.res[0].total).toBe(0);
  });
  it("a bad file throws the tool's own message", () => {
    expect(() => householdCsv({ text: "hello\nworld", units: "kwh" })).toThrow();
  });
});

describe("meter jobs", () => {
  const demo = read("public/data/meter_demo.json");
  it("example school meter gives the deployed site's numbers", () => {
    const y = Float64Array.from(demo.meters.Eagle_education_Norah, (v: number | null) => (v === null ? NaN : v));
    const o = meterSeries({ y, start: Date.UTC(2016, 0, 1) });
    expect(o.valid).toBe(17435);
    expect(o.flagged).toBe(261);
    expect(o.st.length).toBe(22);
    expect(o.daily.length).toBe(Math.ceil(y.length / 24));
    expect(o.dflag.filter(Boolean).length).toBeGreaterThan(0);
  });
  it("CSV job reads a file into hours", () => {
    const rows = ["time,kwh"];
    for (let h = 0; h < 24 * 10; h++) rows.push(`${new Date(Date.UTC(2026, 0, 1, h)).toISOString().slice(0, 16).replace("T", " ")},${h % 24 === 3 ? 0 : 5 + (h % 5)}`);
    const o = meterCsv({ text: rows.join("\n"), units: "kwh" });
    expect(o.y.length).toBe(240);
    expect(o.byCheck.zero_run).toBe(10);
    expect(o.column).toBe("kwh");
  });
});

describe("worker message handling", () => {
  it("answers each message with its id, and turns file problems into plain messages", async () => {
    const posted: unknown[] = [];
    vi.stubGlobal("self", { postMessage: (m: unknown) => posted.push(m) });
    await import("../src/lib/compute.worker");
    const onmessage = (globalThis as unknown as { self: { onmessage: (e: { data: unknown }) => void } }).self.onmessage;
    onmessage({ data: { id: 1, job: "householdCsv", args: { text: "a,b\nx,y", units: "kwh" } } });
    onmessage({ data: { id: 2, job: "nope", args: {} } });
    const rows = ["date,kwh"]; for (let i = 0; i < 10; i++) rows.push(`2026-01-${String(i + 1).padStart(2, "0")},${i + 1}`);
    onmessage({ data: { id: 3, job: "householdCsv", args: { text: rows.join("\n"), units: "kwh" } } });
    const [a, b, c] = posted as { id: number; ok: boolean; input?: boolean; error?: string; value?: { res: unknown[] } }[];
    expect(a).toMatchObject({ id: 1, ok: false, input: true });
    expect(a.error!.length).toBeGreaterThan(10);
    expect(b).toMatchObject({ id: 2, ok: false, input: false });
    expect(c.id).toBe(3); expect(c.ok).toBe(true); expect(c.value!.res.length).toBe(10);
    vi.unstubAllGlobals();
  });
});
