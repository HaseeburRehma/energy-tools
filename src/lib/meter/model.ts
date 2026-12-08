// Meter tool: hourly readings -> flags with a plain reason for each.
// Rules exactly as in meter-data-quality, with its frozen hybrid settings (zero_min 1, stuck_min 12, spike_k 8).
// Expected value: the median of the same weekday and hour over the previous 8 weeks (at least 4 known),
// and a typical miss from the same 8 weeks. The study used a fixed 2016 profile; a moving
// reference is used here because a building's level can change for good (one demo meter rose 8x in 2016).
import { InputError, num, parseTime, readTable, guessDayFirst, every } from "../csv/parse";

// The study's frozen "hybrid" settings (rules + expected value): results/frozen_params.json
export const RULES = { zero_min: 1, stuck_min: 12, spike_k: 8 };
export const K_POINT = 5;
export const K_WINDOW = 6;
export const CHECKS = ["negative", "zero_run", "stuck", "spike", "far_from_expected_hour", "far_from_expected_day"] as const;
export type Check = (typeof CHECKS)[number];
export type Masks = Record<Check, Uint8Array>;
const HOUR = 3_600_000;

export const NAMES: Record<Check, string> = {
  negative: "negative reading", zero_run: "run of zeros", stuck: "frozen reading", spike: "one-hour spike",
  far_from_expected_hour: "far from the expected value (one hour)",
  far_from_expected_day: "far from the expected value (24-hour average)",
};
export const MEANING: Record<Check, string> = {
  negative: "Use below zero, which a consumption meter can't record",
  zero_run: "Exactly zero, hour after hour",
  stuck: "The same value repeated for hours",
  spike: "One hour far above or below both neighbours",
  far_from_expected_hour: "One hour far from what this building usually uses at that time",
  far_from_expected_day: "A whole day above or below the usual level",
};
export const TODO: Record<Check, string> = {
  negative: "Check the meter's wiring and whether it was swapped or reset.",
  zero_run: "Check whether the meter or its data link was down; if the building was really shut, no action.",
  stuck: "Check the meter and the data logger: a frozen value usually means the logger is repeating its last reading.",
  spike: "Usually a transmission glitch or a catch-up reading after a gap; check the bill period, then ignore or correct it.",
  far_from_expected_hour: "Check whether something unusual happened in the building at that time.",
  far_from_expected_day: "Check for a real change (new equipment, changed opening hours, a closed wing) or a meter that was swapped or rescaled.",
};

export function nanstd(y: ArrayLike<number>): number {
  let s = 0, n = 0;
  for (let i = 0; i < y.length; i++) if (!Number.isNaN(y[i])) { s += y[i]; n++; }
  if (!n) return NaN;
  const m = s / n;
  let q = 0;
  for (let i = 0; i < y.length; i++) if (!Number.isNaN(y[i])) q += (y[i] - m) ** 2;
  return Math.sqrt(q / n);
}

function medianOf(a: number[]): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, z) => x - z);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Centred rolling median that skips NaN, like pandas rolling(w, center=True, min_periods).median(). */
export function rollingMedian(x: ArrayLike<number>, w: number, minPeriods: number): Float64Array {
  const n = x.length;
  const out = new Float64Array(n).fill(NaN);
  // pandas center=True: for odd w the window is i ± (w-1)/2
  const after = Math.floor((w - 1) / 2), before = w - 1 - after;
  // sorted window of the non-NaN values
  const win: number[] = [];
  const ins = (v: number) => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } win.splice(lo, 0, v); };
  const del = (v: number) => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } win.splice(lo, 1); };
  let lo = 0, hi = -1; // current window [lo, hi]
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - before), b = Math.min(n - 1, i + after);
    while (hi < b) { hi++; if (!Number.isNaN(x[hi])) ins(x[hi]); }
    while (lo < a) { if (!Number.isNaN(x[lo])) del(x[lo]); lo++; }
    if (win.length >= minPeriods) {
      const m = win.length >> 1;
      out[i] = win.length % 2 ? win[m] : (win[m - 1] + win[m]) / 2;
    }
  }
  return out;
}

/** Centred rolling mean that skips NaN (pandas rolling(w, center=True, min_periods).mean()). */
export function rollingMean(x: ArrayLike<number>, w: number, minPeriods: number): Float64Array {
  const n = x.length;
  const out = new Float64Array(n).fill(NaN);
  const after = Math.floor((w - 1) / 2), before = w - 1 - after;
  let s = 0, c = 0, lo = 0, hi = -1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - before), b = Math.min(n - 1, i + after);
    while (hi < b) { hi++; if (!Number.isNaN(x[hi])) { s += x[hi]; c++; } }
    while (lo < a) { if (!Number.isNaN(x[lo])) { s -= x[lo]; c--; } lo++; }
    if (c >= minPeriods) out[i] = s / c;
  }
  return out;
}

function runs(mask: ArrayLike<number>): [number, number][] {
  const out: [number, number][] = [];
  let s = -1;
  for (let i = 0; i <= mask.length; i++) {
    const on = i < mask.length && mask[i];
    if (on && s < 0) s = i;
    if (!on && s >= 0) { out.push([s, i]); s = -1; }
  }
  return out;
}

/** The four hand-written rules, one mask each (port of mdq.rule_reasons). */
export function ruleReasons(y: Float64Array, sd: number, p = RULES) {
  const n = y.length;
  const v = (i: number) => !Number.isNaN(y[i]);
  const negative = new Uint8Array(n), zero_run = new Uint8Array(n), stuck = new Uint8Array(n), spike = new Uint8Array(n);
  const isZero = new Uint8Array(n);
  for (let i = 0; i < n; i++) { if (v(i) && y[i] < 0) negative[i] = 1; if (v(i) && y[i] === 0) isZero[i] = 1; }
  for (const [s, e] of runs(isZero)) if (e - s >= p.zero_min) zero_run.fill(1, s, e);
  const same = new Uint8Array(n);
  for (let i = 1; i < n; i++) if (v(i) && v(i - 1) && Math.abs(y[i] - y[i - 1]) <= 1e-3 * sd && y[i] > 0) same[i] = 1;
  for (const [s, e] of runs(same)) if (e - s + 1 >= p.stuck_min) stuck.fill(1, Math.max(0, s - 1), e);
  const d = new Float64Array(n).fill(NaN);
  for (let i = 1; i < n; i++) d[i] = y[i] - y[i - 1];
  const absd = d.map(Math.abs);
  const med = rollingMedian(absd, 169, 48);
  for (let i = 0; i < n; i++) {
    const spread = med[i] * 1.4826 + 1e-3 * sd + 1e-9;
    const up = d[i], down = i + 1 < n ? -d[i + 1] : NaN;
    if (Number.isNaN(up) || Number.isNaN(down) || Number.isNaN(spread)) continue;
    if (Math.sign(up) === Math.sign(down) && Math.min(Math.abs(up), Math.abs(down)) > p.spike_k * spread && v(i)) spike[i] = 1;
  }
  return { negative, zero_run, stuck, spike };
}

/** Expected value for each hour: median of the same hour 1..8 weeks earlier (at least 4 known).
 *  Scale for each hour: 1.4826 x the median absolute miss of the expected value over the previous 8 weeks
 *  (at least one week of misses), so it follows the building's level when that changes. */
export function expected(y: Float64Array): { pred: Float64Array; scale: Float64Array } {
  const n = y.length;
  const pred = new Float64Array(n).fill(NaN);
  const scale = new Float64Array(n).fill(NaN);
  const W = 8 * 168;
  const win: number[] = []; // sorted |miss| of the previous W hours
  const at = (v: number) => { let lo = 0, hi = win.length; while (lo < hi) { const m = (lo + hi) >> 1; if (win[m] < v) lo = m + 1; else hi = m; } return lo; };
  const miss = new Float64Array(n).fill(NaN);
  for (let t = 0; t < n; t++) {
    if (t - W - 1 >= 0 && !Number.isNaN(miss[t - W - 1])) win.splice(at(miss[t - W - 1]), 1);
    if (t >= 1 && !Number.isNaN(miss[t - 1])) win.splice(at(miss[t - 1]), 0, miss[t - 1]);
    const past: number[] = [];
    for (let k = 1; k <= 8; k++) { const j = t - 168 * k; if (j >= 0 && !Number.isNaN(y[j])) past.push(y[j]); }
    if (past.length >= 4) { pred[t] = medianOf(past); if (!Number.isNaN(y[t])) miss[t] = Math.abs(y[t] - pred[t]); }
    if (win.length >= 168) {
      const m = win.length >> 1;
      scale[t] = Math.max(1.4826 * (win.length % 2 ? win[m] : (win[m - 1] + win[m]) / 2), 1e-9);
    }
  }
  return { pred, scale };
}

export function reasons(y: Float64Array, sd: number) {
  const r = ruleReasons(y, sd);
  const { pred, scale } = expected(y);
  const n = y.length;
  const z = new Float64Array(n).fill(NaN);
  for (let t = 0; t < n; t++) z[t] = (y[t] - pred[t]) / scale[t];
  const za = rollingMean(z.map(Math.abs), 24, 12);
  const hour = new Uint8Array(n), day = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
    if (Number.isNaN(y[t])) continue;
    if (Math.abs(z[t]) > K_POINT) hour[t] = 1;
    if ((Number.isNaN(za[t]) ? 0 : za[t]) > K_WINDOW) day[t] = 1;
  }
  const masks: Masks = { ...r, far_from_expected_hour: hour, far_from_expected_day: day };
  return { masks, pred, scale };
}

// ------------------------------------------------------------------ dates and words
export const fmtHour = (ms: number) => new Date(ms).toISOString().slice(11, 13);
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dstr = (ms: number, year = true) => {
  const d = new Date(ms);
  return `${WD[d.getUTCDay()]} ${String(d.getUTCDate()).padStart(2, "0")} ${MO[d.getUTCMonth()]}${year ? " " + d.getUTCFullYear() : ""}`;
};

/** EU (last Sunday of March / October) and US (2nd Sunday of March / 1st Sunday of November) clock changes. */
export function clockChange(ms: number): string | null {
  const d = new Date(ms);
  if (d.getUTCHours() > 4) return null;
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  const nthSunday = (mo: number, nth: number) => { const f = new Date(Date.UTC(y, mo, 1)).getUTCDay(); return 1 + ((7 - f) % 7) + 7 * (nth - 1); };
  const lastSunday = (mo: number) => { const l = new Date(Date.UTC(y, mo + 1, 0)); return l.getUTCDate() - l.getUTCDay(); };
  if (m === 2 && day === lastSunday(2)) return "European clocks went forward";
  if (m === 9 && day === lastSunday(9)) return "European clocks went back";
  if (m === 2 && day === nthSunday(2, 2)) return "US clocks went forward";
  if (m === 10 && day === nthSunday(10, 1)) return "US clocks went back";
  return null;
}

export const kwh = (v: number) => (Math.abs(v) < 0.01 ? `${+v.toPrecision(6)} kWh` : `${v.toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kWh`);
const k0 = (v: number) => v.toLocaleString("en", { maximumFractionDigits: 0 });

function nanmean(a: ArrayLike<number>) { let s = 0, c = 0; for (let i = 0; i < a.length; i++) if (!Number.isNaN(a[i])) { s += a[i]; c++; } return c ? s / c : NaN; }
function nansum(a: ArrayLike<number>) { let s = 0; for (let i = 0; i < a.length; i++) if (!Number.isNaN(a[i])) s += a[i]; return s; }
function argmaxAbsDiff(y: Float64Array, p: Float64Array, s: number, e: number) {
  let best = s, bv = -1;
  for (let t = s; t < e; t++) { const v = Math.abs(y[t] - p[t]); if (!Number.isNaN(v) && v > bv) { bv = v; best = t; } }
  return best;
}

export function when(start: number, t0: number, t1: number): string {
  const a = start + t0 * HOUR, b = start + t1 * HOUR;
  if (t1 - t0 === 1) return `${dstr(a)}, ${fmtHour(a)}:00–${fmtHour(b)}:00`;
  const sameYear = new Date(a).getUTCFullYear() === new Date(b).getUTCFullYear();
  return `${dstr(a)} ${fmtHour(a)}:00 to ${dstr(b, false)}${sameYear ? "" : " " + new Date(b).getUTCFullYear()} ${fmtHour(b)}:00`;
}

export function sentence(check: Check, y: Float64Array, pred: Float64Array, start: number, s: number, e: number): string {
  const L = e - s;
  const seg = y.subarray(s, e), ex = pred.subarray(s, e);
  const expTxt = Number.isNaN(nanmean(ex)) ? "" : `, where about ${k0(nanmean(ex))} kWh an hour was expected`;
  if (check === "negative") return `The meter reported negative use (as low as ${kwh(Math.min(...Array.from(seg).filter((v) => !Number.isNaN(v))))}). A consumption meter can't run backwards.`;
  if (check === "zero_run") return `The reading was exactly 0 for ${L} hour${L > 1 ? "s" : ""}${expTxt}.`;
  if (check === "stuck") {
    const v = medianOf(Array.from(seg).filter((x) => !Number.isNaN(x)));
    const dead = v < 0.01 * nanmean(ex) ? " (effectively zero)" : "";
    return `The reading stayed at about ${kwh(v)}${dead} for ${L} hours without changing${expTxt}. Real use always moves a little from hour to hour.`;
  }
  if (check === "spike") {
    const t = Number.isNaN(nanmean(ex)) ? s : argmaxAbsDiff(y, pred, s, e);
    const nb = nanmean([y[t - 1], y[Math.min(t + 1, y.length - 1)]]);
    const ms = start + t * HOUR;
    let txt = `At ${fmtHour(ms)}:00 the reading was ${kwh(y[t])}, against ${kwh(nb)} in the hours either side.`;
    const cc = clockChange(ms);
    if (cc) txt += ` This was the night ${cc}: if the building is there, two hours of use were probably logged as one.`;
    return txt;
  }
  if (check === "far_from_expected_hour") {
    const t = argmaxAbsDiff(y, pred, s, e);
    return `At ${fmtHour(start + t * HOUR)}:00 the reading was ${kwh(y[t])} where about ${kwh(pred[t])} was expected for that hour and weekday (from the previous 8 weeks).`;
  }
  const pct = 100 * (nansum(seg) / nansum(ex) - 1);
  return `Over these ${L} hours the building used ${Math.abs(pct).toFixed(0)}% ${pct > 0 ? "more" : "less"} than in the same hours of the previous 8 weeks.`;
}

export interface Stretch { start: number; end: number; hours: number; checks: Partial<Record<Check, number>>; main: Check; when: string; text: string }

export function stretches(m: Masks, y: Float64Array, pred: Float64Array, start: number, merge = 3): Stretch[] {
  const n = y.length;
  const any = new Uint8Array(n);
  for (const k of CHECKS) for (let i = 0; i < n; i++) any[i] |= m[k][i];
  const groups: [number, number][] = [];
  for (const [a, b] of runs(any)) {
    if (groups.length && a - groups[groups.length - 1][1] <= merge) groups[groups.length - 1][1] = b;
    else groups.push([a, b]);
  }
  return groups.map(([a, b]) => {
    const checks: Partial<Record<Check, number>> = {};
    for (const k of CHECKS) { let c = 0; for (let i = a; i < b; i++) c += m[k][i]; if (c) checks[k] = c; }
    // a specific rule (zeros, frozen, spike, negative) names the stretch when it fired; the expected-value
    // checks name it only when no rule did, because their 24-hour window also lights up the hours around a fault
    const all = Object.keys(checks) as Check[];
    const rules = all.filter((k) => CHECKS.indexOf(k) < 4);
    const keys = rules.length ? rules : all;
    const main = keys.reduce((p, q) => (checks[q]! > checks[p]! || (checks[q] === checks[p] && CHECKS.indexOf(q) < CHECKS.indexOf(p)) ? q : p));
    return { start: a, end: b, hours: b - a, checks, main, when: when(start, a, b), text: sentence(main, y, pred, start, a, b) };
  });
}

// ------------------------------------------------------------------ upload
export type Units = "kwh" | "kw" | "wh";

/** Readings -> an hourly kWh series on a full hourly grid (NaN where missing).
 *  Energy readings (kWh, Wh) are added up within each hour; power readings (kW) are averaged. */
export function hourlyFromCsv(text: string, opts: { valueCol?: number; units: Units }) {
  const t = readTable(text);
  const col = opts.valueCol ?? t.numericCols[0];
  const dayFirst = guessDayFirst(t.rows.slice(0, 500).map((r) => r[t.timeCol]));
  const pts: [number, number][] = [];
  let bad = 0;
  for (const r of t.rows) {
    const ms = parseTime(r[t.timeCol] ?? "", dayFirst);
    if (Number.isNaN(ms)) { bad++; continue; }
    const v = num(r[col]);
    pts.push([ms, opts.units === "wh" ? v / 1000 : v]);
  }
  if (pts.length < 2) throw new InputError("Too few readings with a valid date.");
  pts.sort((a, b) => a[0] - b[0]);
  const steps = pts.slice(1, 2001).map((p, i) => p[0] - pts[i][0]).filter((s) => s > 0).sort((a, b) => a - b);
  const step = steps.length ? steps[steps.length >> 1] : HOUR;
  if (step > HOUR) throw new InputError("Readings are further apart than one hour. Hourly or finer readings are needed.");
  const first = Math.floor(pts[0][0] / HOUR) * HOUR;
  const last = Math.floor(pts[pts.length - 1][0] / HOUR) * HOUR;
  const n = (last - first) / HOUR + 1;
  if (n > 24 * 366 * 5) throw new InputError("More than 5 years of hourly readings. Upload up to 5 years at a time.");
  const sum = new Float64Array(n), cnt = new Uint16Array(n);
  for (const [ms, v] of pts) {
    if (Number.isNaN(v)) continue;
    const i = (Math.floor(ms / HOUR) * HOUR - first) / HOUR;
    sum[i] += v; cnt[i]++;
  }
  const perHour = Math.max(1, Math.round(HOUR / step));
  const y = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) if (cnt[i]) y[i] = opts.units === "kw" ? sum[i] / cnt[i] : sum[i];
  const note: string[] = [];
  if (bad) note.push(`${bad} rows without a readable date were skipped.`);
  if (perHour > 1) note.push(`Readings every ${every(step)} were combined into ${n.toLocaleString("en")} hours.`);
  const missing = y.filter((v) => Number.isNaN(v)).length;
  if (missing) note.push(`${missing.toLocaleString("en")} hours have no reading.`);
  return { start: first, y, note, column: t.header[col], columns: t.numericCols.map((c) => ({ index: c, name: t.header[c] })) };
}
