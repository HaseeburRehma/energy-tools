/**
 * Hour-by-hour solar + battery model for one home under scheduled load-shedding.
 * A line-by-line port of simulate.py, feeders.py, schedule_rule.py and economics.py from
 * github.com/HaseeburRehma/solar-battery-sizing (commit 858cb9a). tests/solar.test.ts checks it against the Python results.
 */

export type Slab = [number | null, number, number]; // [top units, rate, fixed charge per kW]

export interface Inputs {
  monthly_kwh: number[];
  daily_shape: number[];
  battery_round_trip_efficiency: number;
  battery_usable_fraction: number;
  inverter_kw: number;
  tariff_mode: "flat" | "iesco_a1";
  tariff_pkr_per_kwh: number;
  export_pkr_per_kwh: number;
  sanctioned_load_kw: number;
  a1_slabs: Slab[];
  a1_protected_slabs: Slab[];
  protected_allowed: boolean;
  tou_peak_pkr_per_kwh: number;
  tou_offpeak_pkr_per_kwh: number;
  tou_fixed_pkr_per_kw: number;
  tou_peak_start_by_month: number[];
  adjustments_pkr_per_kwh: number;
  gst: number;
  panel_pkr_per_kw: number;
  battery_pkr_per_kwh: number;
  metering?: "net_billing" | "net_metering";
  net_metering_excess_pkr_per_kwh?: number;
  bills_are?: "demand" | "grid_on_purchases";
}

export interface BatteryRule {
  reserve: number; // share of the battery kept for outages while the grid is on
  gridKw: number; // grid charging rate
  gridHours: Iterable<number>; // hours of the day the grid may charge the battery
  lookahead?: number; // if set: follow the outage schedule instead of a fixed reserve
}

export interface Result {
  covered: number;
  bought: number;
  sold: number;
  bill: number;
  capex: number;
  daysUnserved: number;
  unservedHours: number;
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const daysInMonth = (y: number, m: number) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

/** Python's round(): halves go to the even neighbour. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

export function buildLoad(c: Inputs, year: number, outage: Set<number>): number[] {
  let shapeSum = c.daily_shape.reduce((a, b) => a + b, 0);
  if ((c.bills_are ?? "demand") === "grid_on_purchases") {
    const on = c.daily_shape.reduce((a, x, h) => a + (outage.has(h) ? 0 : x), 0);
    shapeSum = on > 0 ? on : shapeSum;
  }
  const load: number[] = [];
  c.monthly_kwh.forEach((kwh, i) => {
    const days = daysInMonth(year, i + 1);
    for (let d = 0; d < days; d++) for (const s of c.daily_shape) load.push((kwh / days) * s / shapeSum);
  });
  return load;
}

export function monthOfHour(n: number): number[] {
  const year = n === 8784 ? 2020 : 2023;
  const out: number[] = [];
  for (let m = 0; m < 12; m++) for (let i = 0; i < 24 * daysInMonth(year, m + 1); i++) out.push(m);
  return out;
}

function a1MonthBill(c: Inputs, units: number, peakUnits: number, maxKw: number, prot: boolean): number {
  const kw = c.sanctioned_load_kw;
  let energy: number, fixed: number;
  if (kw >= 5) {
    energy = peakUnits * c.tou_peak_pkr_per_kwh + (units - peakUnits) * c.tou_offpeak_pkr_per_kwh;
    fixed = c.tou_fixed_pkr_per_kw * Math.max(0.5 * kw, maxKw);
  } else if (prot) {
    const [[top1, rate1, fixed1], [, rate2, fixed2]] = c.a1_protected_slabs;
    energy = Math.min(units, top1 as number) * rate1 + Math.max(0, units - (top1 as number)) * rate2;
    fixed = (units <= (top1 as number) ? fixed1 : fixed2) * kw;
  } else {
    let slab = c.a1_slabs[c.a1_slabs.length - 1];
    for (const s of c.a1_slabs) {
      slab = s;
      if (s[0] === null || units <= s[0]) break;
    }
    energy = units * slab[1];
    fixed = slab[2] * kw;
  }
  return (energy + units * c.adjustments_pkr_per_kwh + fixed) * (1 + c.gst);
}

export function yearlyBill(c: Inputs, units: number[], peak: number[], maxKw: number[], exported: number[]): number {
  let rate = c.export_pkr_per_kwh;
  if ((c.metering ?? "net_billing") === "net_metering") {
    rate = c.net_metering_excess_pkr_per_kwh ?? 0;
    const nu: number[] = [], np: number[] = [], ex: number[] = [];
    for (let i = 0; i < units.length; i++) {
      const offpeak = units[i] - peak[i];
      const rest = Math.max(0, exported[i] - offpeak);
      np.push(Math.max(0, peak[i] - rest));
      nu.push(Math.max(0, offpeak - exported[i]) + np[i]);
      ex.push(Math.max(0, rest - peak[i]));
    }
    units = nu; peak = np; exported = ex;
  }
  if (c.tariff_mode === "flat") {
    return units.reduce((a, b) => a + b, 0) * c.tariff_pkr_per_kwh - exported.reduce((a, b) => a + b, 0) * rate;
  }
  const topProtected = c.a1_protected_slabs[c.a1_protected_slabs.length - 1][0] as number;
  const u = units.map(roundHalfEven);
  let total = 0;
  for (let m = 0; m < 12; m++) {
    let prot = c.protected_allowed && c.sanctioned_load_kw < 5;
    for (let k = 0; prot && k < 7; k++) prot = u[(((m - k) % 12) + 12) % 12] <= topProtected;
    total += a1MonthBill(c, u[m], peak[m], maxKw[m], prot) - exported[m] * rate;
  }
  return total;
}

/** kWh the next outage block needs if it starts within `lookahead` hours of hour t; forecast from the day before. */
export function outageNeed(c: Inputs, load: number[], outage: Set<number>, t: number, lookahead: number): number {
  for (let k = 1; k <= lookahead; k++) {
    if (outage.has((t + k) % 24)) {
      let need = 0, j = t + k;
      while (outage.has(j % 24) && j < t + k + 24) {
        const past = j >= 24 ? j - 24 : j;
        need += Math.min(load[past % load.length], c.inverter_kw);
        j++;
      }
      return need;
    }
  }
  return 0;
}

export function simulate(c: Inputs, pv: number[], load: number[], outage: Set<number>, rule: BatteryRule,
                         panelKw: number, batteryKwh: number): Result {
  const eff = Math.sqrt(c.battery_round_trip_efficiency);
  const usable = batteryKwh * c.battery_usable_fraction;
  const gridHours = new Set(rule.gridHours);
  let soc = 0, bought = 0, sold = 0, unserved = 0, outageLoad = 0, unservedHours = 0;
  const months = monthOfHour(load.length);
  const units = Array(12).fill(0), peak = Array(12).fill(0), maxKw = Array(12).fill(0), exported = Array(12).fill(0);
  const dayShort = new Set<number>();
  for (let t = 0; t < load.length; t++) {
    const h = t % 24;
    const gridOn = !outage.has(h);
    let need = gridOn ? load[t] : Math.min(load[t], c.inverter_kw);
    const solar = panelKw * pv[t];
    const direct = Math.min(solar, need);
    need -= direct;
    let surplus = solar - direct;
    const charge = Math.min(surplus, (usable - soc) / eff);
    soc += charge * eff;
    surplus -= charge;
    let floor = gridOn ? usable * rule.reserve : 0;
    if (gridOn && rule.lookahead !== undefined) floor = Math.min(usable, outageNeed(c, load, outage, t, rule.lookahead) / eff);
    const discharge = Math.min(need, Math.max(0, soc - floor) * eff);
    soc -= discharge / eff;
    need -= discharge;
    if (gridOn) {
      const rate = gridHours.has(h) ? rule.gridKw : 0;
      const gridCharge = Math.min(rate, Math.max(0, floor - soc) / eff);
      soc += gridCharge * eff;
      bought += need + gridCharge;
      sold += surplus;
      const m = months[t];
      units[m] += need + gridCharge;
      exported[m] += surplus;
      maxKw[m] = Math.max(maxKw[m], need + gridCharge);
      const start = c.tou_peak_start_by_month[m];
      if (start <= h && h < start + 4) peak[m] += need + gridCharge;
    } else {
      outageLoad += load[t];
      const short = need + Math.max(0, load[t] - c.inverter_kw);
      unserved += short;
      if (short > 1e-9) {
        unservedHours++;
        dayShort.add(Math.floor(t / 24));
      }
    }
  }
  return {
    covered: outageLoad ? 1 - unserved / outageLoad : 1,
    bought, sold,
    bill: yearlyBill(c, units, peak, maxKw, exported),
    capex: panelKw * c.panel_pkr_per_kw + batteryKwh * c.battery_pkr_per_kwh,
    daysUnserved: dayShort.size, unservedHours,
  };
}

// ---------------------------------------------------------------- the set-ups compared in the study
export const NIGHT = Array.from({ length: 24 }, (_, h) => h).filter((h) => h < 9 || h >= 17);
const ALL_DAY = Array.from({ length: 24 }, (_, h) => h);
export const UPS_CHARGER_PKR = 60000; // assumption in the study, not sourced
export const LOOKAHEAD = 3;

export interface Setup {
  panel: number;
  battery: number;
  rule: BatteryRule;
  upsKept?: boolean;
  solarInOutages?: boolean;
}

export const SETUPS: Record<string, Setup> = {
  ups_only_2_5kWh: { panel: 0, battery: 2.5, rule: { reserve: 1, gridKw: 1, gridHours: ALL_DAY } },
  solar_3kW_no_battery: { panel: 3, battery: 0, rule: { reserve: 0, gridKw: 0, gridHours: [] } },
  solar_3kW_2_5kWh_backup_grid_charge: { panel: 3, battery: 2.5, rule: { reserve: 1, gridKw: 1, gridHours: NIGHT } },
  solar_3kW_5kWh_all_day: { panel: 3, battery: 5, rule: { reserve: 0, gridKw: 0, gridHours: [] } },
  solar_3kW_2_5kWh_schedule_aware: { panel: 3, battery: 2.5, rule: { reserve: 0, gridKw: 1, gridHours: ALL_DAY, lookahead: LOOKAHEAD } },
  solar_3kW_5kWh_schedule_aware: { panel: 3, battery: 5, rule: { reserve: 0, gridKw: 1, gridHours: ALL_DAY, lookahead: LOOKAHEAD } },
  ups_kept_plus_solar_3kW_off_in_outages: { panel: 3, battery: 2.5, rule: { reserve: 1, gridKw: 1, gridHours: ALL_DAY }, upsKept: true, solarInOutages: false },
  ups_kept_plus_solar_3kW_on_in_outages: { panel: 3, battery: 2.5, rule: { reserve: 1, gridKw: 1, gridHours: ALL_DAY }, upsKept: true, solarInOutages: true },
};

export interface SetupResult extends Result { name: string; }

/** Dark-home bill and every set-up's result for one daily outage schedule (schedule_rule.run). */
export function runSetups(c: Inputs, pv: number[], load: number[], outage: Set<number>,
                          setups: Record<string, Setup> = SETUPS): { dark: number; results: SetupResult[] } {
  const dark = simulate(c, pv, load, outage, { reserve: 0, gridKw: 0, gridHours: [] }, 0, 0).bill;
  const results: SetupResult[] = [];
  for (const [name, s] of Object.entries(setups)) {
    const p = s.solarInOutages === false ? pv.map((x, t) => (outage.has(t % 24) ? 0 : x)) : pv;
    const r = simulate(c, p, load, outage, s.rule, s.panel, s.battery);
    if (s.upsKept) r.capex = s.panel * c.panel_pkr_per_kw;
    else if (s.panel === 0) r.capex += UPS_CHARGER_PKR;
    results.push({ name, ...r });
  }
  return { dark, results };
}

// ---------------------------------------------------------------- lifetime value (economics.py)
export const LIFE_YEARS = 25;
export const PV_DEGRADATION = 0.005;
export const BATTERY_LIFE_YEARS = 10;
export const BATTERY_PKR_PER_KWH = 55000;
export const INVERTER_YEAR = 12;
export const INVERTER_PKR = 150000;

export function cashFlows(capex: number, saving: number, batteryKwh: number): number[] {
  const flows = [-capex];
  for (let y = 1; y <= LIFE_YEARS; y++) {
    let f = saving * (1 - PV_DEGRADATION) ** (y - 1);
    if (batteryKwh && y % BATTERY_LIFE_YEARS === 0 && y < LIFE_YEARS) f -= batteryKwh * BATTERY_PKR_PER_KWH;
    if (y === INVERTER_YEAR) f -= INVERTER_PKR;
    flows.push(f);
  }
  return flows;
}

export const npv = (flows: number[], rate: number) => flows.reduce((a, f, t) => a + f / (1 + rate) ** t, 0);

/** First year in which the discounted running total turns positive and stays positive; null if never. */
export function discountedPayback(flows: number[], rate: number): number | null {
  let total = 0;
  let first: number | null = null;
  flows.forEach((f, t) => {
    total += f / (1 + rate) ** t;
    if (total >= 0 && first === null) first = t;
    else if (total < 0) first = null;
  });
  return first;
}
