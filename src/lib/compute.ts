// The heavy work of each tool, as plain functions of plain data. They run in a Web Worker
// (src/lib/compute.worker.ts) so the page stays responsive, and directly when workers are unavailable.
import { readTable } from "@/lib/csv/parse";
import { analyse, daysFromCsv, type Day, type DayResult, type Units } from "@/lib/household/model";
import { CHECKS, hourlyFromCsv, nanstd, reasons, stretches, type Check, type Masks, type Stretch } from "@/lib/meter/model";
import { buildLoad, cashFlows, discountedPayback, npv, runSetups, SETUPS, type Inputs, type Setup } from "@/lib/solar/model";

const HOUR = 3_600_000, DAY = 86_400_000;
export type Column = { index: number; name: string };

// ---------------------------------------------------------------- household
export interface HouseholdOut { res: DayResult[]; notes: string[]; cols: Column[] }

export function householdCsv(a: { text: string; col?: number; units: Units }): HouseholdOut {
  const t = readTable(a.text);
  const { days, note } = daysFromCsv(a.text, { valueCol: a.col, units: a.units });
  return { res: analyse(days), notes: note, cols: t.numericCols.map((i) => ({ index: i, name: t.header[i] })) };
}

export function householdDays(a: { days: Day[] }): HouseholdOut {
  return { res: analyse(a.days), notes: [], cols: [] };
}

// ---------------------------------------------------------------- meter
export interface MeterOut {
  start: number; y: Float64Array; column: string; note: string[]; cols: Column[];
  masks: Masks; pred: Float64Array; scale: Float64Array; st: Stretch[]; any: Uint8Array;
  byCheck: Record<Check, number>; valid: number; flagged: number;
  daily: number[]; dflag: boolean[]; dstart: number;
}

export function meterSeries(a: { y: Float64Array; start: number; note?: string[]; column?: string; cols?: Column[] }): MeterOut {
  const { y, start } = a;
  const { masks, pred, scale } = reasons(y, nanstd(y));
  const st = stretches(masks, y, pred, start);
  const n = y.length;
  const any = new Uint8Array(n);
  for (const k of CHECKS) for (let i = 0; i < n; i++) any[i] |= masks[k][i];
  const byCheck = Object.fromEntries(CHECKS.map((k) => [k, masks[k].reduce((s, b) => s + b, 0)])) as Record<Check, number>;
  let valid = 0, flagged = 0;
  for (let i = 0; i < n; i++) { if (!Number.isNaN(y[i])) valid++; flagged += any[i]; }
  // daily totals for the overview chart (days with fewer than 20 hours are left blank)
  const d0 = Math.floor(start / DAY) * DAY, off = (start - d0) / HOUR;
  const daily: number[] = [], dflag: boolean[] = [];
  for (let k = 0; k * 24 - off < n; k++) {
    let s = 0, c = 0, f = false;
    for (let h = 0; h < 24; h++) {
      const i = k * 24 + h - off;
      if (i < 0 || i >= n) continue;
      if (!Number.isNaN(y[i])) { s += y[i]; c++; }
      if (any[i]) f = true;
    }
    daily.push(c >= 20 ? (s * 24) / c : NaN); dflag.push(f);
  }
  return { start, y, column: a.column ?? "", note: a.note ?? [], cols: a.cols ?? [], masks, pred, scale, st, any, byCheck, valid, flagged, daily, dflag, dstart: d0 };
}

export function meterCsv(a: { text: string; col?: number; units: Units }): MeterOut {
  const r = hourlyFromCsv(a.text, { valueCol: a.col, units: a.units });
  return meterSeries({ y: r.y, start: r.start, note: r.note, column: r.column, cols: r.columns });
}

// ---------------------------------------------------------------- solar
export const YEARS = [2019, 2020, 2021, 2022, 2023];
export interface SolarRow { name: string; capex: number; covered: number; days: number; bill: number; saving: number; payback: number | null; npv: number; solarInOutage: boolean }
export interface SolarOut { rows: SolarRow[]; baseBill: number; baseCovered: number; best: string; cheapest: string | null }

export function solar(a: { inputs: Inputs; pv: Record<number, number[]>; outage: number[]; custom: Setup | null; now: "none" | "ups"; rate: number }): SolarOut {
  const out = new Set(a.outage);
  const setups: Record<string, Setup> = { ...SETUPS };
  if (a.custom) setups.custom = a.custom;
  const per: Record<string, { covered: number[]; days: number[]; bill: number[]; capex: number; vsDark: number[]; vsUps: number[] }> = {};
  const darkBills: number[] = [], upsBills: number[] = [];
  for (const y of YEARS) {
    const { dark, results } = runSetups(a.inputs, a.pv[y], buildLoad(a.inputs, y, out), out, setups);
    const ups = results.find((r) => r.name === "ups_only_2_5kWh")!.bill;
    darkBills.push(dark); upsBills.push(ups);
    for (const r of results) {
      const e = (per[r.name] ??= { covered: [], days: [], bill: [], capex: r.capex, vsDark: [], vsUps: [] });
      e.covered.push(r.covered); e.days.push(r.daysUnserved); e.bill.push(r.bill); e.vsDark.push(dark - r.bill); e.vsUps.push(ups - r.bill);
    }
  }
  const rows = Object.entries(per)
    .filter(([name]) => (a.now === "ups" ? !name.startsWith("ups_only") : !name.startsWith("ups_kept")))
    .map(([name, e]): SolarRow => {
      const saving = Math.min(...(a.now === "ups" ? e.vsUps : e.vsDark));
      const s = setups[name];
      const flows = cashFlows(e.capex, saving, s.battery);
      return {
        name, capex: e.capex, covered: Math.min(...e.covered), days: Math.max(...e.days),
        bill: e.bill.reduce((x, y) => x + y, 0) / e.bill.length, saving,
        payback: discountedPayback(flows, a.rate), npv: npv(flows, a.rate),
        solarInOutage: s.panel > 0 && s.solarInOutages !== false && !s.upsKept,
      };
    });
  const baseBill = (a.now === "ups" ? upsBills : darkBills).reduce((x, y) => x + y, 0) / YEARS.length;
  const baseCovered = a.now === "ups" ? Math.min(...per.ups_only_2_5kWh.covered) : 0;
  const best = rows.reduce((x, y) => (y.npv > x.npv ? y : x)).name;
  const ok = rows.filter((r) => r.covered >= 0.99);
  const cheapest = ok.length ? ok.reduce((x, y) => (y.capex < x.capex ? y : x)).name : null;
  return { rows, baseBill, baseCovered, best, cheapest };
}

// ---------------------------------------------------------------- dispatch
export const JOBS = { householdCsv, householdDays, meterCsv, meterSeries, solar };
export type Jobs = typeof JOBS;
export type Job = keyof Jobs;
