// Household tool: daily use, the expected value for each day, an expected range, and unusual days.
// Method as in household-energy-forecast (UCI data): expected = average of the previous 7 days
// (at least 5 of them known); the study's gradient-boosting model was not clearly better (4.12 vs 4.36 kWh).
// The range is split-conformal from this household's own earlier errors only, so no day sees its own future.
import { InputError, num, parseTime, readTable, guessDayFirst, every } from "../csv/parse";

export const LEVEL = 0.9;
export const MIN_COVERAGE = 0.9;
export const MIN_CALIBRATION_DAYS = 60;
export const CLEAR_SHARE = 0.3;
export const SUBS = ["kitchen", "laundry", "heater_ac", "other"] as const;
export type Sub = (typeof SUBS)[number];
export const SUB_NAMES: Record<Sub, string> = {
  kitchen: "Kitchen", laundry: "Laundry room", heater_ac: "Water heater + air con", other: "Everything else",
};
const DAY = 86_400_000;

export interface Day {
  date: string; // YYYY-MM-DD
  total: number; // kWh, NaN if unknown
  parts?: Partial<Record<Sub, number>>;
  coverage?: number;
}

export interface DayResult extends Day {
  expected: number; // NaN when not enough history
  low: number;
  high: number;
  flag: "" | "high" | "low";
  explanation?: { part: Sub | "none"; change: number; usual: Record<Sub, number> };
}

export const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Quantile with linear interpolation (NumPy's default). */
export function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function median(v: number[]): number {
  const s = v.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Average of the 7 days before each day, if at least 5 are known (pandas rolling(7, min_periods=5)). */
export function mean7(totals: number[]): number[] {
  return totals.map((_, i) => {
    let s = 0, n = 0;
    for (let k = i - 7; k < i; k++) if (k >= 0 && !Number.isNaN(totals[k])) { s += totals[k]; n++; }
    return n >= 5 ? s / n : NaN;
  });
}

export function lag7(totals: number[]): number[] {
  return totals.map((_, i) => (i >= 7 ? totals[i - 7] : NaN));
}

/** Expected value, range and flag for every day. */
export function analyse(days: Day[]): DayResult[] {
  const totals = days.map((d) => d.total);
  const exp = mean7(totals);
  const rel: number[] = []; // relative errors of earlier days, kept sorted
  const out: DayResult[] = [];
  const hasParts = days.some((d) => d.parts && SUBS.every((s) => d.parts![s] !== undefined));
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    let low = NaN, high = NaN, flag: DayResult["flag"] = "";
    if (!Number.isNaN(exp[i]) && rel.length >= MIN_CALIBRATION_DAYS) {
      const a = (1 - LEVEL) / 2;
      low = exp[i] * (1 + quantile(rel, a));
      high = exp[i] * (1 + quantile(rel, 1 - a));
      if (!Number.isNaN(d.total)) flag = d.total > high ? "high" : d.total < low ? "low" : "";
    }
    const r: DayResult = { ...d, expected: exp[i], low, high, flag };
    if (flag && hasParts) r.explanation = explain(days, i, flag, d.total - exp[i]);
    out.push(r);
    // only now is this day's error known: add it for the days after
    if (!Number.isNaN(exp[i]) && !Number.isNaN(d.total) && exp[i] > 0) insertSorted(rel, (d.total - exp[i]) / exp[i]);
  }
  return out;
}

function insertSorted(a: number[], v: number) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; }
  a.splice(lo, 0, v);
}

/** Which part of the home moved: compare each part with the median of the same weekday over the previous 8 weeks. */
function explain(days: Day[], i: number, flag: "high" | "low", gap: number): DayResult["explanation"] | undefined {
  const usual = {} as Record<Sub, number>;
  const diffs = {} as Record<Sub, number>;
  for (const s of SUBS) {
    usual[s] = median(Array.from({ length: 8 }, (_, k) => days[i - 7 * (k + 1)]?.parts?.[s] ?? NaN));
    diffs[s] = (days[i].parts?.[s] ?? NaN) - usual[s];
    if (Number.isNaN(diffs[s])) return undefined;
  }
  const sign = flag === "high" ? 1 : -1;
  const key = SUBS.reduce((a, b) => (sign * diffs[b] > sign * diffs[a] ? b : a));
  const clear = sign * diffs[key] >= CLEAR_SHARE * Math.abs(gap);
  return { part: clear ? key : "none", change: diffs[key], usual };
}

export type Units = "kwh" | "kw" | "wh";

/** Turn an uploaded table into whole days. Readings finer than a day are added up;
 *  days with less than 90% of their readings are left out, others scaled up for the few missing readings. */
export function daysFromCsv(text: string, opts: { valueCol?: number; units: Units }): { days: Day[]; note: string[] } {
  const t = readTable(text);
  const col = opts.valueCol ?? t.numericCols[0];
  const dayFirst = guessDayFirst(t.rows.slice(0, 500).map((r) => r[t.timeCol]));
  const pts: [number, number][] = [];
  let bad = 0;
  for (const r of t.rows) {
    const ms = parseTime(r[t.timeCol] ?? "", dayFirst);
    if (Number.isNaN(ms)) { bad++; continue; }
    pts.push([ms, num(r[col])]);
  }
  if (pts.length < 2) throw new InputError("Too few readings with a valid date.");
  pts.sort((a, b) => a[0] - b[0]);
  const steps = pts.slice(1, 2001).map((p, i) => p[0] - pts[i][0]).filter((s) => s > 0).sort((a, b) => a - b);
  const step = steps.length ? steps[steps.length >> 1] : DAY;
  if (step > DAY) throw new InputError("Readings are further apart than one day. Daily or finer readings are needed.");
  const perDay = Math.round(DAY / step);
  const note: string[] = [];
  if (bad) note.push(`${bad} rows without a readable date were skipped.`);
  const byDay = new Map<number, { sum: number; n: number; neg: boolean }>();
  for (const [ms, v] of pts) {
    const d = Math.floor(ms / DAY) * DAY;
    const e = byDay.get(d) ?? { sum: 0, n: 0, neg: false };
    if (!Number.isNaN(v)) {
      const kwh = opts.units === "kw" ? (v * step) / 3_600_000 : opts.units === "wh" ? v / 1000 : v;
      e.sum += kwh; e.n++; if (v < 0) e.neg = true;
    }
    byDay.set(d, e);
  }
  const first = Math.min(...byDay.keys()), last = Math.max(...byDay.keys());
  if ((last - first) / DAY > 20 * 366) throw new InputError("The dates span more than 20 years. Check the date column.");
  const days: Day[] = [];
  let dropped = 0, neg = 0;
  for (let d = first; d <= last; d += DAY) {
    const e = byDay.get(d);
    const coverage = e ? Math.min(1, e.n / perDay) : 0;
    if (e?.neg) neg++;
    const ok = coverage >= MIN_COVERAGE;
    if (!ok) dropped++;
    days.push({ date: iso(d), total: ok ? e!.sum / coverage : NaN, coverage });
  }
  if (perDay > 1 && dropped) note.push(`${dropped} days had less than 90% of their readings and are left out.`);
  if (perDay > 1) note.push(`Readings every ${every(step)} were added up into ${days.length} days.`);
  const known = days.filter((d) => !Number.isNaN(d.total));
  const avg = known.reduce((a, d) => a + d.total, 0) / Math.max(1, known.length);
  if (avg > 150 && opts.units !== "kw") note.push(`That is ${Math.round(avg)} kWh a day, a lot for one home. If the readings are power, choose "kW, average power"; if they are in Wh, choose "Wh".`);
  if (neg) note.push(`${neg} days contain negative readings (solar export?). They are included as given.`);
  return { days, note };
}

/** Euros, if a price is given. */
export const eur = (kwh: number, price?: number) => (price ? kwh * price : NaN);
