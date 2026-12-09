// The solar tool's entries, kept in this browser's localStorage so a reload does not lose them.
// Anything stored is checked field by field; a bad or old value falls back to the default.

export interface Saved {
  lang: "en" | "ur";
  feeder: string | null; // "code|feeder name"
  level: string;
  outage: number[];
  months: string[];
  billsAre: "demand" | "grid_on_purchases";
  now: "none" | "ups";
  kw: string;
  prot: boolean;
  metering: "net_billing" | "net_metering";
  exportRate: string;
  panelPrice: string;
  batteryPrice: string;
  rate: number;
  cPanel: string;
  cBattery: string;
  cRule: "schedule" | "full" | "allday";
}

export const KEY = "energy-tools:solar:v1";

export const DEFAULTS: Omit<Saved, "months"> = {
  lang: "en", feeder: null, level: "4", outage: [3, 9, 15, 21], billsAre: "demand", now: "none", kw: "4", prot: false,
  metering: "net_billing", exportRate: "10", panelPrice: "165000", batteryPrice: "55000", rate: 0.1,
  cPanel: "4", cBattery: "5", cRule: "schedule",
};

const oneOf = <T,>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
const text = (v: unknown, d: string) => (typeof v === "string" && v.length <= 20 ? v : d);

/** Turn whatever was stored into valid entries. `months` is the example to fall back to. */
export function clean(raw: unknown, months: string[]): Saved {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const D = DEFAULTS;
  const outage = Array.isArray(r.outage) && r.outage.length <= 24 && r.outage.every((h) => Number.isInteger(h) && h >= 0 && h < 24)
    ? [...new Set(r.outage as number[])].sort((a, b) => a - b) : D.outage;
  const ms = Array.isArray(r.months) && r.months.length === 12 && r.months.every((m) => typeof m === "string" && m.length <= 12)
    ? (r.months as string[]) : months;
  return {
    lang: oneOf(r.lang, ["en", "ur"] as const, D.lang),
    feeder: typeof r.feeder === "string" && r.feeder.length <= 120 ? r.feeder : null,
    level: text(r.level, D.level),
    outage,
    months: ms,
    billsAre: oneOf(r.billsAre, ["demand", "grid_on_purchases"] as const, D.billsAre),
    now: oneOf(r.now, ["none", "ups"] as const, D.now),
    kw: text(r.kw, D.kw),
    prot: typeof r.prot === "boolean" ? r.prot : D.prot,
    metering: oneOf(r.metering, ["net_billing", "net_metering"] as const, D.metering),
    exportRate: text(r.exportRate, D.exportRate),
    panelPrice: text(r.panelPrice, D.panelPrice),
    batteryPrice: text(r.batteryPrice, D.batteryPrice),
    rate: oneOf(r.rate, [0.05, 0.1, 0.15] as const, D.rate),
    cPanel: text(r.cPanel, D.cPanel),
    cBattery: text(r.cBattery, D.cBattery),
    cRule: oneOf(r.cRule, ["schedule", "full", "allday"] as const, D.cRule),
  };
}

export function load(months: string[]): Saved {
  try { return clean(JSON.parse(localStorage.getItem(KEY) ?? "null"), months); }
  catch { return clean(null, months); }
}

export function store(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or full storage: entries just aren't kept */ }
}

export function forget() {
  try { localStorage.removeItem(KEY); } catch { /* nothing to do */ }
}

/** Number from a text field: commas allowed as thousands separators; NaN if it isn't a number. */
export const num = (s: string) => { const t = s.replace(/,/g, "").trim(); if (!t) return NaN; const v = Number(t); return Number.isFinite(v) ? v : NaN; };
