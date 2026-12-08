"use client";
import { useEffect, useMemo, useState } from "react";
import BarChart from "@/components/BarChart";
import { STRINGS, type Lang } from "./strings";
import { buildLoad, cashFlows, discountedPayback, npv, runSetups, SETUPS, LOOKAHEAD, NIGHT, type Inputs, type Setup } from "@/lib/solar/model";
import { download, toCsv } from "@/lib/download";

interface Feeder { grid: string; feeder: string; code: string; hours: Record<string, number[]> }
const YEARS = [2019, 2020, 2021, 2022, 2023];
const ALL_DAY = Array.from({ length: 24 }, (_, h) => h);
const rs = (v: number) => `${v < -0.5 ? "−" : ""}Rs ${Math.abs(Math.round(v)).toLocaleString("en")}`;
type Rule = "schedule" | "full" | "allday";

export default function SolarTool() {
  const [lang, setLang] = useState<Lang>("en");
  const t = STRINGS[lang];
  const [base, setBase] = useState<Inputs | null>(null);
  const [pv, setPv] = useState<Record<number, number[]> | null>(null);
  const [feeders, setFeeders] = useState<Feeder[]>([]);
  const [loadErr, setLoadErr] = useState(false);

  const [q, setQ] = useState("");
  const [feeder, setFeeder] = useState<Feeder | null>(null);
  const [level, setLevel] = useState("4");
  const [outage, setOutage] = useState<number[]>([3, 9, 15, 21]);
  const [months, setMonths] = useState<string[]>([]);
  const [billsAre, setBillsAre] = useState<"demand" | "grid_on_purchases">("demand");
  const [now, setNow] = useState<"none" | "ups">("none");
  const [kw, setKw] = useState("4");
  const [prot, setProt] = useState(false);
  const [metering, setMetering] = useState<"net_billing" | "net_metering">("net_billing");
  const [exportRate, setExportRate] = useState("10");
  const [panelPrice, setPanelPrice] = useState("165000");
  const [batteryPrice, setBatteryPrice] = useState("55000");
  const [rate, setRate] = useState(0.1);
  const [cPanel, setCPanel] = useState("4");
  const [cBattery, setCBattery] = useState("5");
  const [cRule, setCRule] = useState<Rule>("schedule");
  const [metric, setMetric] = useState<"npv" | "covered" | "saving">("npv");

  useEffect(() => {
    (async () => {
      try {
        const [d, f, ...p] = await Promise.all([
          fetch("/data/solar/defaults.json").then((r) => r.json()),
          fetch("/data/solar/feeders.json").then((r) => r.json()),
          ...YEARS.map((y) => fetch(`/data/solar/pv_${y}.json`).then((r) => r.json())),
        ]);
        setBase(d.inputs);
        setMonths(d.inputs.monthly_kwh.map(String));
        setFeeders(f);
        setPv(Object.fromEntries(YEARS.map((y, i) => [y, p[i]])));
      } catch { setLoadErr(true); }
    })();
  }, []);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return feeders.filter((f) => `${f.feeder} ${f.grid} ${f.code}`.toLowerCase().includes(s)).slice(0, 30);
  }, [q, feeders]);

  const num = (s: string) => { const v = Number(s.replace(/,/g, "")); return Number.isFinite(v) ? v : NaN; };

  const inputs: Inputs | null = useMemo(() => {
    if (!base) return null;
    const m = months.map(num);
    const vals = [num(kw), num(exportRate), num(panelPrice), num(batteryPrice)];
    if (m.length !== 12 || m.some((v) => !(v >= 0 && v <= 5000)) || vals.some((v) => !(v >= 0)) || num(kw) <= 0) return null;
    return {
      ...base, monthly_kwh: m, bills_are: billsAre, sanctioned_load_kw: num(kw), protected_allowed: prot, metering,
      net_metering_excess_pkr_per_kwh: 25.32, export_pkr_per_kwh: num(exportRate),
      panel_pkr_per_kw: num(panelPrice), battery_pkr_per_kwh: num(batteryPrice),
    };
  }, [base, months, billsAre, kw, prot, metering, exportRate, panelPrice, batteryPrice]);

  const custom = useMemo((): Setup | null => {
    const p = num(cPanel), b = num(cBattery);
    if (!(p >= 0 && p <= 30 && b >= 0 && b <= 60) || (p === 0 && b === 0)) return null;
    const rule = cRule === "schedule" ? { reserve: 0, gridKw: 1, gridHours: ALL_DAY, lookahead: LOOKAHEAD }
      : cRule === "full" ? { reserve: 1, gridKw: 1, gridHours: p > 0 ? NIGHT : ALL_DAY }
      : { reserve: 0, gridKw: 0, gridHours: [] };
    return { panel: p, battery: b, rule };
  }, [cPanel, cBattery, cRule]);

  const result = useMemo(() => {
    if (!inputs || !pv) return null;
    const out = new Set(outage);
    const setups: Record<string, Setup> = { ...SETUPS };
    if (custom) setups.custom = custom;
    const per: Record<string, { covered: number[]; days: number[]; bill: number[]; capex: number; vsDark: number[]; vsUps: number[] }> = {};
    const darkBills: number[] = [], upsBills: number[] = [];
    for (const y of YEARS) {
      const { dark, results } = runSetups(inputs, pv[y], buildLoad(inputs, y, out), out, setups);
      const ups = results.find((r) => r.name === "ups_only_2_5kWh")!.bill;
      darkBills.push(dark); upsBills.push(ups);
      for (const r of results) {
        const e = (per[r.name] ??= { covered: [], days: [], bill: [], capex: r.capex, vsDark: [], vsUps: [] });
        e.covered.push(r.covered); e.days.push(r.daysUnserved); e.bill.push(r.bill); e.vsDark.push(dark - r.bill); e.vsUps.push(ups - r.bill);
      }
    }
    const rows = Object.entries(per)
      .filter(([name]) => (now === "ups" ? !name.startsWith("ups_only") : !name.startsWith("ups_kept")))
      .map(([name, e]) => {
        const saving = Math.min(...(now === "ups" ? e.vsUps : e.vsDark));
        const battery = setups[name].battery;
        const flows = cashFlows(e.capex, saving, battery);
        const pb = discountedPayback(flows, rate);
        return {
          name, capex: e.capex, covered: Math.min(...e.covered), days: Math.max(...e.days),
          bill: e.bill.reduce((a, b) => a + b, 0) / e.bill.length, saving,
          payback: pb, npv: npv(flows, rate), solarInOutage: setups[name].panel > 0 && setups[name].solarInOutages !== false && !setups[name].upsKept,
        };
      });
    const baseBill = (now === "ups" ? upsBills : darkBills).reduce((a, b) => a + b, 0) / YEARS.length;
    const baseCovered = now === "ups" ? Math.min(...per.ups_only_2_5kWh.covered) : 0;
    const best = rows.reduce((a, b) => (b.npv > a.npv ? b : a)).name;
    const ok = rows.filter((r) => r.covered >= 0.99);
    const cheapest = ok.length ? ok.reduce((a, b) => (b.capex < a.capex ? b : a)).name : null;
    return { rows, baseBill, baseCovered, best, cheapest };
  }, [inputs, pv, outage, custom, now, rate]);

  const label = (name: string) => (name === "custom" ? t.custom(num(cPanel), num(cBattery)) : t.setups[name]);
  const toggleHour = (h: number) => setOutage((o) => (o.includes(h) ? o.filter((x) => x !== h) : [...o, h].sort((a, b) => a - b)));
  function pickFeeder(f: Feeder) {
    setFeeder(f); setQ("");
    const lv = f.hours[level] ? level : Object.keys(f.hours)[0];
    setLevel(lv); setOutage(f.hours[lv] ?? []);
  }

  function save() {
    if (!result) return;
    download("solar-options.csv", toCsv(
      ["option", "price_pkr", "outage_use_covered_pct", "days_with_unserved_outage_use", "yearly_bill_pkr", "yearly_saving_pkr", "discounted_payback_years", `npv_${Math.round(rate * 100)}pct_pkr`],
      result.rows.map((r) => [STRINGS.en.setups[r.name] ?? STRINGS.en.custom(num(cPanel), num(cBattery)), Math.round(r.capex), (r.covered * 100).toFixed(1), r.days, Math.round(r.bill), Math.round(r.saving), r.payback ?? "never", Math.round(r.npv)]),
    ));
  }

  const ur = lang === "ur";
  return (
    <div dir={ur ? "rtl" : "ltr"} lang={ur ? "ur" : "en"} className={ur ? "ur" : undefined}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <h1 style={{ flex: "1 1 300px" }}>{t.title}</h1>
        <div className="toggle" role="group" aria-label="Language / زبان">
          <button type="button" aria-pressed={!ur} onClick={() => setLang("en")} lang="en">English</button>
          <button type="button" aria-pressed={ur} onClick={() => setLang("ur")} lang="ur" style={{ fontFamily: "var(--urdu)" }}>اردو</button>
        </div>
      </div>
      <p className="lead">{t.lead}</p>
      {t.draft && <p className="note warn">{t.draft}</p>}
      {loadErr && <p className="error" role="alert">The solar data could not be loaded. Reload the page.</p>}
      {!pv && !loadErr && <p className="muted">{t.loading}</p>}

      {base && (
        <>
          <h2>{t.step1}</h2>
          <div className="grid2">
            <div>
              <label>{t.searchFeeder}
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Banni, I-10, 6404" dir="ltr" />
              </label>
              <p className="muted" style={{ fontSize: "0.85rem", margin: "4px 0 0" }}>{t.searchHint}</p>
              {q && (
                <ul className="list" style={{ gap: 4, marginTop: 8, maxHeight: 260, overflow: "auto" }}>
                  {matches.length === 0 && <li className="muted">{t.noMatch}</li>}
                  {matches.map((f) => (
                    <li key={f.code + f.feeder} style={{ padding: 0 }}>
                      <button type="button" onClick={() => pickFeeder(f)} style={{ width: "100%", border: 0, justifyContent: "flex-start" }} dir="ltr">
                        <b>{f.feeder}</b> <span className="muted">· {f.grid} · {f.code}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {feeder && (
                <p style={{ marginTop: 10 }} dir="ltr"><b>{feeder.feeder}</b> <span className="muted">({feeder.grid}, {feeder.code})</span></p>
              )}
            </div>
            <div>
              {feeder ? (
                <label>{t.hoursPerDay}
                  <select value={level} onChange={(e) => { const lv = e.target.value; setLevel(lv); setOutage(feeder.hours[lv] ?? []); }}>
                    {Object.keys(feeder.hours).map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </label>
              ) : (
                <p className="muted" style={{ margin: "26px 0 0" }}>{t.orTap}</p>
              )}
            </div>
          </div>
          <p style={{ margin: "14px 0 6px" }} className="muted">{t.outageHours}</p>
          <div className="hours" dir="ltr">
            {ALL_DAY.map((h) => (
              <button key={h} type="button" aria-pressed={outage.includes(h)} onClick={() => toggleHour(h)} aria-label={`${h}:00`}>
                {String(h).padStart(2, "0")}
              </button>
            ))}
          </div>

          <h2>{t.step2}</h2>
          <p className="muted" style={{ marginTop: -6 }}>{t.example}</p>
          <p style={{ margin: "0 0 6px" }}>{t.monthly}</p>
          <div className="months">
            {t.months.map((m, i) => (
              <label key={m}>{m}
                <input type="text" inputMode="numeric" value={months[i] ?? ""} dir="ltr" onChange={(e) => setMonths((o) => o.map((v, j) => (j === i ? e.target.value : v)))} />
              </label>
            ))}
          </div>
          <div className="fields" style={{ marginTop: 12 }}>
            <label>{t.billsAre}
              <select value={billsAre} onChange={(e) => setBillsAre(e.target.value as typeof billsAre)}>
                <option value="demand">{t.demand}</option>
                <option value="grid_on_purchases">{t.purchases}</option>
              </select>
            </label>
          </div>

          <h2>{t.step3}</h2>
          <div className="fields">
            <label>{t.now}
              <select value={now} onChange={(e) => setNow(e.target.value as typeof now)}>
                <option value="none">{t.nowNone}</option>
                <option value="ups">{t.nowUps}</option>
              </select>
            </label>
            <label>{t.sanctioned}<input type="text" inputMode="decimal" value={kw} dir="ltr" onChange={(e) => setKw(e.target.value)} /></label>
            <label>{t.metering}
              <select value={metering} onChange={(e) => setMetering(e.target.value as typeof metering)}>
                <option value="net_billing">{t.netBilling}</option>
                <option value="net_metering">{t.netMetering}</option>
              </select>
            </label>
            <label>{t.exportRate}<input type="text" inputMode="decimal" value={exportRate} dir="ltr" onChange={(e) => setExportRate(e.target.value)} /></label>
            <label>{t.panelPrice}<input type="text" inputMode="numeric" value={panelPrice} dir="ltr" onChange={(e) => setPanelPrice(e.target.value)} /></label>
            <label>{t.batteryPrice}<input type="text" inputMode="numeric" value={batteryPrice} dir="ltr" onChange={(e) => setBatteryPrice(e.target.value)} /></label>
            <label>{t.rate}
              <select value={rate} onChange={(e) => setRate(+e.target.value)}>
                {[0.05, 0.1, 0.15].map((r) => <option key={r} value={r}>{r * 100}%</option>)}
              </select>
            </label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 24 }}>
              <input type="checkbox" checked={prot} onChange={(e) => setProt(e.target.checked)} style={{ width: 20, height: 20 }} />{t.protectedL}
            </label>
          </div>

          <h2>{t.step4}</h2>
          <div className="fields">
            <label>{t.panels}<input type="text" inputMode="decimal" value={cPanel} dir="ltr" onChange={(e) => setCPanel(e.target.value)} /></label>
            <label>{t.battery}<input type="text" inputMode="decimal" value={cBattery} dir="ltr" onChange={(e) => setCBattery(e.target.value)} /></label>
            <label>{t.rule}
              <select value={cRule} onChange={(e) => setCRule(e.target.value as Rule)}>
                <option value="schedule">{t.ruleSchedule}</option>
                <option value="full">{t.ruleFull}</option>
                <option value="allday">{t.ruleAllDay}</option>
              </select>
            </label>
          </div>

          <h2>{t.results}</h2>
          {!inputs && <p className="error" role="alert">{t.badInput}</p>}
          {result && (
            <section aria-live="polite">
              <p className="muted">{t.resultsNote} {t.baselineBill(rs(result.baseBill))}</p>
              <div className="tablewrap">
                <table className="stack">
                  <thead>
                    <tr><th>{t.setup}</th><th className="n">{t.price}</th><th className="n">{t.covered}</th><th className="n">{t.daysShort}</th><th className="n">{t.saving}</th><th className="n">{t.payback}</th><th className="n">{t.npv} ({rate * 100}%)</th></tr>
                  </thead>
                  <tbody>
                    {now === "ups" && (
                      <tr><td>{t.current}: {t.setups.ups_only_2_5kWh}</td><td className="n nil">–</td><td className="n num" data-label={t.covered}>{(result.baseCovered * 100).toFixed(1)}%</td><td className="n nil">–</td><td className="n nil">–</td><td className="n nil">–</td><td className="n nil">–</td></tr>
                    )}
                    {result.rows.map((r) => (
                      <tr key={r.name} className={r.name === result.best ? "best" : undefined}>
                        <td>
                          {label(r.name)}{r.solarInOutage && " *"}
                          {r.name === result.best && <> <span className="tag">{t.best}</span></>}
                          {r.name === result.cheapest && <> <span className="tag">{t.cheapest}</span></>}
                        </td>
                        <td className="n num" data-label={t.price}>{rs(r.capex)}</td>
                        <td className="n num" data-label={t.covered}>{(r.covered * 100).toFixed(1)}%</td>
                        <td className="n num" data-label={t.daysShort}>{r.days}</td>
                        <td className="n num" data-label={t.saving}>{rs(r.saving)}</td>
                        <td className="n" data-label={t.payback}><span>{r.payback === null ? t.never : <><span className="num">{r.payback}</span> {t.years}</>}</span></td>
                        <td className="n num" data-label={`${t.npv} (${rate * 100}%)`} style={{ color: r.npv < 0 ? "var(--bad)" : undefined }}>{rs(r.npv)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ fontSize: "0.88rem" }}>* {t.needHybrid}</p>

              <div className="row" style={{ justifyContent: "space-between", marginTop: 20 }}>
                <div className="toggle" role="group" aria-label={t.chartBy}>
                  {([["npv", t.chartNpv], ["covered", t.chartCovered], ["saving", t.chartSaving]] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={metric === k} onClick={() => setMetric(k)}>{l}</button>
                  ))}
                </div>
                <button type="button" onClick={save}>{t.download}</button>
              </div>
              <BarChart
                rtl={ur}
                ariaLabel={metric === "npv" ? t.chartNpv : metric === "covered" ? t.chartCovered : t.chartSaving}
                unit={metric === "covered" ? "%" : ""}
                fmt={metric === "covered" ? (v) => v.toFixed(1) : (v) => rs(v)}
                bars={result.rows.map((r) => ({
                  label: label(r.name),
                  value: metric === "npv" ? r.npv : metric === "covered" ? r.covered * 100 : r.saving,
                  color: r.name === "custom" ? "var(--violet)" : "var(--blue)",
                }))}
              />

              <details dir="ltr" lang="en" style={{ fontFamily: "var(--font)", lineHeight: 1.55 }}>
                <summary>{t.howTitle}</summary>
                <p>Each option is simulated hour by hour over each weather year (2019–2023): solar goes to the house first, surplus charges the battery, the battery covers what solar can&apos;t, and the rest comes from the grid when it is on, or goes unserved when it is off. Solar output is from PVGIS (European Commission, JRC) for Rawalpindi, panels tilted 30° facing south, 14% system loss. Your monthly units are spread over each day with one typical daily shape (most use in the evening).</p>
                <p><b>Bill:</b> IESCO residential tariff A-1 (S.R.O. 279(I)/2026): slab rates and fixed charges below 5 kW sanctioned load, time-of-use rates from 5 kW, Rs 2.50 per unit adjustments and 18% GST. Units you sell earn the net-billing rate; under net metering they cancel units bought in the same month first (excess at Rs 25.32).</p>
                <p><b>Battery rules:</b> &quot;kept full&quot; holds the whole battery for outages and lets the grid refill it at night; &quot;used all day&quot; spends it whenever solar falls short; &quot;follows the schedule&quot; spends it freely except in the 3 hours before a scheduled outage, when it holds what the coming outage needs (judged from the same hours the day before) and the grid tops it up. This assumes outages come as published.</p>
                <p><b>Value:</b> the yearly saving (worst of five weather years) over 25 years, panels losing 0.5% a year, the battery replaced every 10 years at Rs 55,000 per kWh and the inverter in year 12 at Rs 150,000, discounted at the rate you choose. &quot;Pays back in&quot; is the first year the discounted total turns positive and stays positive. Lit outage hours have no price here, so the value of backup is understated.</p>
                <p><b>Limits:</b> one daily shape all year; the same outage hours every day; no unscheduled outages; no shading or dust; no inverter standby use (about 30–60 W); prices are late-2026 dealer quotes and change quickly. The feeder list covers Rawalpindi City &amp; Cantt only. Check a real quote before you buy. This is not financial advice.</p>
                <p>Study: <a href="https://github.com/HaseeburRehma/solar-battery-sizing/tree/858cb9a85b52dc4cedbc4c74e5cf518d220c372d">solar-battery-sizing</a> (code, sources and full results). Load-shedding schedule: iesco.com.pk. Solar data: PVGIS © European Union.</p>
              </details>
            </section>
          )}
        </>
      )}
    </div>
  );
}
