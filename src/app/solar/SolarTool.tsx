"use client";
import { useEffect, useMemo, useState } from "react";
import BarChart from "@/components/BarChart";
import { LockIcon } from "@/components/Icons";
import { STRINGS, type Lang } from "./strings";
import { LOOKAHEAD, NIGHT, type Inputs, type Setup } from "@/lib/solar/model";
import { YEARS, type SolarOut, type SolarRow } from "@/lib/compute";
import { errorText, Superseded, useCompute } from "@/lib/useCompute";
import { clean, DEFAULTS, forget, load, num, store, type Saved } from "@/lib/solar/saved";
import { download, toCsv } from "@/lib/download";

interface Feeder { grid: string; feeder: string; code: string; hours: Record<string, number[]> }
const ALL_DAY = Array.from({ length: 24 }, (_, h) => h);
const rs = (v: number) => `${v < -0.5 ? "−" : ""}Rs ${Math.abs(Math.round(v)).toLocaleString("en")}`;
const fkey = (f: Feeder) => `${f.code}|${f.feeder}`;
type Rule = Saved["cRule"];

export default function SolarTool() {
  const { run, busy } = useCompute();
  const [lang, setLang] = useState<Lang>("en");
  const t = STRINGS[lang];
  const [base, setBase] = useState<Inputs | null>(null);
  const [example, setExample] = useState<string[]>([]);
  const [pv, setPv] = useState<Record<number, number[]> | null>(null);
  const [feeders, setFeeders] = useState<Feeder[]>([]);
  const [loadErr, setLoadErr] = useState(false);
  const [ready, setReady] = useState(false);

  const [q, setQ] = useState("");
  const [feeder, setFeeder] = useState<Feeder | null>(null);
  const [level, setLevel] = useState(DEFAULTS.level);
  const [outage, setOutage] = useState<number[]>(DEFAULTS.outage);
  const [months, setMonths] = useState<string[]>([]);
  const [billsAre, setBillsAre] = useState<Saved["billsAre"]>(DEFAULTS.billsAre);
  const [now, setNow] = useState<Saved["now"]>(DEFAULTS.now);
  const [kw, setKw] = useState(DEFAULTS.kw);
  const [prot, setProt] = useState(DEFAULTS.prot);
  const [metering, setMetering] = useState<Saved["metering"]>(DEFAULTS.metering);
  const [exportRate, setExportRate] = useState(DEFAULTS.exportRate);
  const [panelPrice, setPanelPrice] = useState(DEFAULTS.panelPrice);
  const [batteryPrice, setBatteryPrice] = useState(DEFAULTS.batteryPrice);
  const [rate, setRate] = useState(DEFAULTS.rate);
  const [cPanel, setCPanel] = useState(DEFAULTS.cPanel);
  const [cBattery, setCBattery] = useState(DEFAULTS.cBattery);
  const [cRule, setCRule] = useState<Rule>(DEFAULTS.cRule);
  const [metric, setMetric] = useState<"npv" | "covered" | "saving">("npv");

  const [result, setResult] = useState<{ out: SolarOut; p: number; b: number; rate: number; now: Saved["now"]; req: object } | null>(null);
  const [calcErr, setCalcErr] = useState("");

  function apply(s: Saved, list: Feeder[]) {
    setLang(s.lang); setLevel(s.level); setOutage(s.outage); setMonths(s.months); setBillsAre(s.billsAre); setNow(s.now);
    setKw(s.kw); setProt(s.prot); setMetering(s.metering); setExportRate(s.exportRate); setPanelPrice(s.panelPrice);
    setBatteryPrice(s.batteryPrice); setRate(s.rate); setCPanel(s.cPanel); setCBattery(s.cBattery); setCRule(s.cRule);
    setFeeder(s.feeder ? list.find((f) => fkey(f) === s.feeder) ?? null : null);
  }

  useEffect(() => {
    (async () => {
      try {
        const get = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
        const [d, f, ...p] = await Promise.all([get("/data/solar/defaults.json"), get("/data/solar/feeders.json"), ...YEARS.map((y) => get(`/data/solar/pv_${y}.json`))]);
        const ex = (d.inputs.monthly_kwh as number[]).map(String);
        setBase(d.inputs); setExample(ex); setFeeders(f);
        setPv(Object.fromEntries(YEARS.map((y, i) => [y, p[i]])));
        apply(load(ex), f);
        setReady(true);
      } catch { setLoadErr(true); }
    })();
  }, []);

  // keep the entries in this browser
  useEffect(() => {
    if (!ready) return;
    store({ lang, feeder: feeder ? fkey(feeder) : null, level, outage, months, billsAre, now, kw, prot, metering, exportRate, panelPrice, batteryPrice, rate, cPanel, cBattery, cRule });
  }, [ready, lang, feeder, level, outage, months, billsAre, now, kw, prot, metering, exportRate, panelPrice, batteryPrice, rate, cPanel, cBattery, cRule]);

  function reset() { forget(); apply(clean(null, example), feeders); setQ(""); }

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return feeders.filter((f) => `${f.feeder} ${f.grid} ${f.code}`.toLowerCase().includes(s)).slice(0, 30);
  }, [q, feeders]);

  // field checks
  const monthBad = months.map((m) => { const v = num(m); return !(v >= 0 && v <= 5000); });
  const kwBad = !(num(kw) > 0 && num(kw) <= 1000);
  const nonNeg = (s: string) => !(num(s) >= 0);
  const exportBad = nonNeg(exportRate), panelBad = nonNeg(panelPrice), batteryBad = nonNeg(batteryPrice);
  const p = num(cPanel), b = num(cBattery);
  const customBad = !(p >= 0 && p <= 30 && b >= 0 && b <= 60) || (p === 0 && b === 0);

  const inputs: Inputs | null = useMemo(() => {
    if (!base || months.length !== 12 || monthBad.some(Boolean) || kwBad || exportBad || panelBad || batteryBad) return null;
    return {
      ...base, monthly_kwh: months.map(num), bills_are: billsAre, sanctioned_load_kw: num(kw), protected_allowed: prot, metering,
      net_metering_excess_pkr_per_kwh: 25.32, export_pkr_per_kwh: num(exportRate),
      panel_pkr_per_kw: num(panelPrice), battery_pkr_per_kwh: num(batteryPrice),
    };
    // monthBad etc. are derived from the listed state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, months, billsAre, kw, prot, metering, exportRate, panelPrice, batteryPrice]);

  const custom = useMemo((): Setup | null => {
    if (customBad) return null;
    const rule = cRule === "schedule" ? { reserve: 0, gridKw: 1, gridHours: ALL_DAY, lookahead: LOOKAHEAD }
      : cRule === "full" ? { reserve: 1, gridKw: 1, gridHours: p > 0 ? NIGHT : ALL_DAY }
      : { reserve: 0, gridKw: 0, gridHours: [] };
    return { panel: p, battery: b, rule };
  }, [customBad, cRule, p, b]);

  // run in the worker, a moment after the last change
  const req = useMemo(() => (inputs && pv ? { inputs, pv, outage, custom, now, rate, p, b } : null), [inputs, pv, outage, custom, now, rate, p, b]);
  useEffect(() => {
    if (!req) return;
    const id = setTimeout(async () => {
      const { p: rp, b: rb, ...args } = req;
      try {
        const out = await run("solar", args);
        setResult({ out, p: rp, b: rb, rate: req.rate, now: req.now, req }); setCalcErr("");
      } catch (e) {
        if (!(e instanceof Superseded)) setCalcErr(errorText(e));
      }
    }, 180);
    return () => clearTimeout(id);
  }, [req, run]);
  const waiting = !!req && result?.req !== req;

  const label = (name: string) => (name === "custom" && result ? t.custom(result.p, result.b) : t.setups[name]);
  const toggleHour = (h: number) => setOutage((o) => (o.includes(h) ? o.filter((x) => x !== h) : [...o, h].sort((x, y) => x - y)));
  function pickFeeder(f: Feeder) {
    setFeeder(f); setQ("");
    const lv = f.hours[level] ? level : Object.keys(f.hours)[0];
    setLevel(lv); setOutage(f.hours[lv] ?? []);
  }

  function save() {
    if (!result) return;
    const r = result;
    download("solar-options.csv", toCsv(
      ["option", "price_pkr", "outage_use_covered_pct", "days_with_unserved_outage_use", "yearly_bill_pkr", "yearly_saving_pkr", "discounted_payback_years", `npv_${Math.round(r.rate * 100)}pct_pkr`],
      r.out.rows.map((x) => [STRINGS.en.setups[x.name] ?? STRINGS.en.custom(r.p, r.b), Math.round(x.capex), (x.covered * 100).toFixed(1), x.days, Math.round(x.bill), Math.round(x.saving), x.payback ?? "never", Math.round(x.npv)]),
    ));
  }

  const ur = lang === "ur";
  const stale = busy || waiting || !inputs;
  const out = result?.out;
  const best = out?.rows.find((r) => r.name === out.best);
  const cheap = out?.cheapest ? out.rows.find((r) => r.name === out.cheapest) : undefined;
  const pct = (v: number) => <span className="num">{(v * 100).toFixed(1)}%</span>;
  const payback = (r: SolarRow) => (r.payback === null ? t.never : <><span className="num">{r.payback}</span> {t.years}</>);

  const Pick = ({ r, tag, top }: { r: SolarRow; tag: string; top?: boolean }) => (
    <div className={`pick${top ? " top" : ""}`}>
      <span className={`tag ${top ? "good" : "blue"}`}>{tag}</span>
      <p className="name">{label(r.name)}{r.solarInOutage && " *"}</p>
      <dl>
        <dt>{t.price}</dt><dd className="num">{rs(r.capex)}</dd>
        <dt>{t.covered}</dt><dd>{pct(r.covered)}</dd>
        <dt>{t.saving}</dt><dd className="num">{rs(r.saving)}</dd>
        <dt>{t.payback}</dt><dd>{payback(r)}</dd>
        <dt>{t.npv}</dt><dd className="num" style={{ color: r.npv < 0 ? "var(--bad)" : undefined }}>{rs(r.npv)}</dd>
      </dl>
    </div>
  );

  const Field = ({ label: l, value, set, bad, err, mode = "decimal", unit }: { label: string; value: string; set: (v: string) => void; bad: boolean; err: string; mode?: "decimal" | "numeric"; unit?: string }) => (
    <label>{l}
      <span className={unit ? "unit" : undefined}>
        <input type="text" inputMode={mode} value={value} dir="ltr" aria-invalid={bad || undefined} onChange={(e) => set(e.target.value)} />
        {unit && <span className="u" dir="ltr">{unit}</span>}
      </span>
      {bad && <span className="field-err">{err}</span>}
    </label>
  );

  return (
    <div dir={ur ? "rtl" : "ltr"} lang={ur ? "ur" : "en"} className={`solar-page${ur ? " ur" : ""}`}>
      <div className="pagehead">
        <div className="pagehead-top">
          <h1>{t.title}</h1>
          <div className="toggle" role="group" aria-label="Language / زبان">
            <button type="button" aria-pressed={!ur} onClick={() => setLang("en")} lang="en">English</button>
            <button type="button" aria-pressed={ur} onClick={() => setLang("ur")} lang="ur" style={{ fontFamily: "var(--urdu)" }}>اردو</button>
          </div>
        </div>
        <p className="lead">{t.lead}</p>
        <p className="private"><LockIcon /> {t.private}</p>
      </div>
      {t.draft && <p className="note warn">{t.draft}</p>}
      {loadErr && <p className="error" role="alert">The solar data could not be loaded. Check your connection and reload the page.</p>}
      {!ready && !loadErr && <p className="busy">{t.loading}</p>}

      {ready && base && (
        <>
          <div className="solar">
            <div>
              <section className="step" aria-labelledby="s1">
                <h2 className="step-title" id="s1"><span className="n">1</span>{t.step1}</h2>
                <label>{t.searchFeeder}
                  <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Banni, I-10, 6404" dir="ltr" autoComplete="off" />
                </label>
                <p className="hint">{t.searchHint}</p>
                {q && (
                  <ul className="feeder-list">
                    {matches.length === 0 && <li className="muted" style={{ padding: 10 }}>{t.noMatch}</li>}
                    {matches.map((f) => (
                      <li key={fkey(f)}>
                        <button type="button" onClick={() => pickFeeder(f)} dir="ltr">
                          <b>{f.feeder}</b> <span className="muted small">{f.grid}, {f.code}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {feeder && (
                  <div className="picked">
                    <span dir="ltr"><b>{feeder.feeder}</b> <span className="muted small">({feeder.grid}, {feeder.code})</span></span>
                    <span className="row" style={{ gap: 8 }}>
                      <select value={level} onChange={(e) => { const lv = e.target.value; setLevel(lv); setOutage(feeder.hours[lv] ?? []); }} aria-label={t.hoursPerDay} style={{ width: "auto" }}>
                        {Object.keys(feeder.hours).map((k) => <option key={k} value={k}>{t.hoursOff(+k || 0)}</option>)}
                      </select>
                      <button type="button" className="ghost" onClick={() => setFeeder(null)}>{t.changeFeeder}</button>
                    </span>
                  </div>
                )}
                {!feeder && <p className="hint" style={{ marginTop: 12 }}>{t.orTap}</p>}
                <p style={{ margin: "14px 0 8px", fontWeight: 600 }}>{t.outageHours}</p>
                <div className="hours" dir="ltr">
                  {ALL_DAY.map((h) => (
                    <button key={h} type="button" aria-pressed={outage.includes(h)} onClick={() => toggleHour(h)} aria-label={`${h}:00 ${outage.includes(h) ? t.powerOff : t.powerOn}`}>
                      {String(h).padStart(2, "0")}
                    </button>
                  ))}
                </div>
                <div className="hours-legend">
                  <span><i style={{ background: "var(--ink)", borderColor: "var(--ink)" }} />{t.powerOff}</span>
                  <span><i style={{ background: "var(--raised)" }} />{t.powerOn}</span>
                  <span className="num" style={{ marginInlineStart: "auto" }}>{outage.length ? t.hoursOff(outage.length) : t.noOutage}</span>
                  {outage.length > 0 && <button type="button" className="ghost" onClick={() => setOutage([])}>{t.clearHours}</button>}
                </div>
              </section>

              <section className="step" aria-labelledby="s2">
                <h2 className="step-title" id="s2"><span className="n">2</span>{t.step2}</h2>
                <p className="hint" style={{ margin: "-6px 0 12px" }}>{t.example}</p>
                <p style={{ margin: "0 0 8px", fontWeight: 600 }}>{t.monthly}</p>
                <div className="months">
                  {t.months.map((m, i) => (
                    <label key={m}>{m}
                      <input type="text" inputMode="numeric" value={months[i] ?? ""} dir="ltr" aria-invalid={monthBad[i] || undefined}
                        onChange={(e) => setMonths((o) => o.map((v, j) => (j === i ? e.target.value : v)))} />
                      {monthBad[i] && <span className="field-err">{t.errMonth}</span>}
                    </label>
                  ))}
                </div>
                <div className="fields" style={{ marginTop: 14 }}>
                  <label>{t.billsAre}
                    <select value={billsAre} onChange={(e) => setBillsAre(e.target.value as Saved["billsAre"])}>
                      <option value="demand">{t.demand}</option>
                      <option value="grid_on_purchases">{t.purchases}</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="step" aria-labelledby="s3">
                <h2 className="step-title" id="s3"><span className="n">3</span>{t.step3}</h2>
                <div className="fields">
                  <label>{t.now}
                    <select value={now} onChange={(e) => setNow(e.target.value as Saved["now"])}>
                      <option value="none">{t.nowNone}</option>
                      <option value="ups">{t.nowUps}</option>
                    </select>
                  </label>
                  {Field({ label: t.sanctioned, value: kw, set: setKw, bad: kwBad, err: t.errPositive, unit: "kW" })}
                  <label>{t.metering}
                    <select value={metering} onChange={(e) => setMetering(e.target.value as Saved["metering"])}>
                      <option value="net_billing">{t.netBilling}</option>
                      <option value="net_metering">{t.netMetering}</option>
                    </select>
                  </label>
                  {Field({ label: t.exportRate, value: exportRate, set: setExportRate, bad: exportBad, err: t.errNonNeg, unit: "Rs" })}
                  {Field({ label: t.panelPrice, value: panelPrice, set: setPanelPrice, bad: panelBad, err: t.errNonNeg, mode: "numeric", unit: "Rs" })}
                  {Field({ label: t.batteryPrice, value: batteryPrice, set: setBatteryPrice, bad: batteryBad, err: t.errNonNeg, mode: "numeric", unit: "Rs" })}
                  <label>{t.rate}
                    <select value={rate} onChange={(e) => setRate(+e.target.value)}>
                      {[0.05, 0.1, 0.15].map((r) => <option key={r} value={r}>{r * 100}%</option>)}
                    </select>
                  </label>
                  <label className="check" style={{ alignSelf: "end" }}>
                    <input type="checkbox" checked={prot} onChange={(e) => setProt(e.target.checked)} />{t.protectedL}
                  </label>
                </div>
              </section>

              <section className="step" aria-labelledby="s4">
                <h2 className="step-title" id="s4"><span className="n">4</span>{t.step4}</h2>
                <div className="fields">
                  {Field({ label: t.panels, value: cPanel, set: setCPanel, bad: customBad, err: t.errSize, unit: "kW" })}
                  {Field({ label: t.battery, value: cBattery, set: setCBattery, bad: customBad, err: t.errSize, unit: "kWh" })}
                  <label>{t.rule}
                    <select value={cRule} onChange={(e) => setCRule(e.target.value as Rule)}>
                      <option value="schedule">{t.ruleSchedule}</option>
                      <option value="full">{t.ruleFull}</option>
                      <option value="allday">{t.ruleAllDay}</option>
                    </select>
                  </label>
                </div>
              </section>
              <p><button type="button" className="ghost" onClick={reset}>{t.reset}</button></p>
            </div>

            <aside className="summary" aria-label={t.summaryTitle}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h2>{t.summaryTitle}</h2>
                {(busy || waiting) && inputs && <span className="busy">{t.updating}</span>}
              </div>
              {!inputs && <p className="error" role="alert" style={{ marginTop: 6 }}>{t.fixField}</p>}
              {out && (
                <div className={stale ? "stale" : undefined}>
                  <p className="base">{t.baselineBill(rs(out.baseBill))}</p>
                  {best && Pick({ r: best, tag: t.best, top: true })}
                  {cheap && cheap.name !== best?.name && Pick({ r: cheap, tag: t.cheapest })}
                  {!cheap && <p className="muted small">{t.noneCovers}</p>}
                  <p className="small">{t.realHomes}</p>
                  <a className="all" href="#results">{t.seeAll}</a>
                </div>
              )}
            </aside>
          </div>

          <section id="results" className={stale ? "stale" : undefined} aria-live="polite" aria-busy={stale}>
            <div className="section-head" style={{ marginTop: 18 }}>
              <h2 style={{ fontSize: "1.3rem" }}>{t.results}</h2>
              <button type="button" onClick={save} disabled={!out}>{t.download}</button>
            </div>
            {!inputs && <p className="error" role="alert">{t.fixField}</p>}
            {calcErr && <p className="error" role="alert">{calcErr}</p>}
            {out && result && (
              <>
                <p className="muted">{t.resultsNote} {t.baselineBill(rs(out.baseBill))}</p>
                <p className="note warn">{t.realHomes}</p>
                <div className="tablewrap">
                  <table className="stack">
                    <thead>
                      <tr><th>{t.setup}</th><th className="n">{t.price}</th><th className="n">{t.covered}</th><th className="n">{t.daysShort}</th><th className="n">{t.saving}</th><th className="n">{t.payback}</th><th className="n">{t.npv} ({result.rate * 100}%)</th></tr>
                    </thead>
                    <tbody>
                      {result.now === "ups" && (
                        <tr><td>{t.current}: {t.setups.ups_only_2_5kWh}</td><td className="n nil">–</td><td className="n" data-label={t.covered}>{pct(out.baseCovered)}</td><td className="n nil">–</td><td className="n nil">–</td><td className="n nil">–</td><td className="n nil">–</td></tr>
                      )}
                      {out.rows.map((r) => (
                        <tr key={r.name} className={r.name === out.best ? "best" : undefined}>
                          <td>
                            {label(r.name)}{r.solarInOutage && " *"}
                            {r.name === out.best && <> <span className="tag good">{t.best}</span></>}
                            {r.name === out.cheapest && <> <span className="tag blue">{t.cheapest}</span></>}
                          </td>
                          <td className="n num" data-label={t.price}>{rs(r.capex)}</td>
                          <td className="n" data-label={t.covered}>{pct(r.covered)}</td>
                          <td className="n num" data-label={t.daysShort}>{r.days}</td>
                          <td className="n num" data-label={t.saving}>{rs(r.saving)}</td>
                          <td className="n" data-label={t.payback}><span>{payback(r)}</span></td>
                          <td className="n num" data-label={`${t.npv} (${result.rate * 100}%)`} style={{ color: r.npv < 0 ? "var(--bad)" : undefined }}>{rs(r.npv)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted small">* {t.needHybrid}</p>

                <div className="section-head">
                  <h2>{t.chartBy}</h2>
                  <div className="toggle" role="group" aria-label={t.chartBy}>
                    {([["npv", t.chartNpv], ["covered", t.chartCovered], ["saving", t.chartSaving]] as const).map(([k, l]) => (
                      <button key={k} type="button" aria-pressed={metric === k} onClick={() => setMetric(k)}>{l}</button>
                    ))}
                  </div>
                </div>
                <BarChart
                  rtl={ur}
                  ariaLabel={metric === "npv" ? t.chartNpv : metric === "covered" ? t.chartCovered : t.chartSaving}
                  unit={metric === "covered" ? "%" : ""}
                  fmt={metric === "covered" ? (v) => v.toFixed(1) : (v) => rs(v)}
                  bars={out.rows.map((r) => ({
                    label: label(r.name),
                    value: metric === "npv" ? r.npv : metric === "covered" ? r.covered * 100 : r.saving,
                    color: r.name === "custom" ? "var(--violet)" : "var(--blue)",
                  }))}
                />
              </>
            )}

            <details className="method" dir="ltr" lang="en" style={{ fontFamily: "var(--font)", lineHeight: 1.55 }}>
              <summary>{t.howTitle}</summary>
              <p>Each option is simulated hour by hour over each weather year (2019–2023): solar goes to the house first, surplus charges the battery, the battery covers what solar can&apos;t, and the rest comes from the grid when it is on, or goes unserved when it is off. Solar output is from PVGIS (European Commission, JRC) for Rawalpindi, panels tilted 30° facing south, 14% system loss. Your monthly units are spread over each day with one typical daily shape (most use in the evening).</p>
              <p><b>Bill:</b> IESCO residential tariff A-1 (S.R.O. 279(I)/2026): slab rates and fixed charges below 5 kW sanctioned load, time-of-use rates from 5 kW, Rs 2.50 per unit adjustments and 18% GST. Units you sell earn the net-billing rate; under net metering they cancel units bought in the same month first (excess at Rs 25.32).</p>
              <p><b>Battery rules:</b> &quot;kept full&quot; holds the whole battery for outages and lets the grid refill it at night; &quot;used all day&quot; spends it whenever solar falls short; &quot;follows the schedule&quot; spends it freely except in the 3 hours before a scheduled outage, when it holds what the coming outage needs (judged from the same hours the day before) and the grid tops it up. This assumes outages come as published.</p>
              <p><b>Value:</b> the yearly saving (worst of five weather years) over 25 years, panels losing 0.5% a year, the battery replaced every 10 years at Rs 55,000 per kWh and the inverter in year 12 at Rs 150,000, discounted at the rate you choose. &quot;Pays back in&quot; is the first year the discounted total turns positive and stays positive. Lit outage hours have no price here, so the value of backup is understated.</p>
              <p><b>Limits:</b> one daily shape all year; the same outage hours every day; no unscheduled outages; no shading or dust; no inverter standby use (about 30–60 W); prices are late-2026 dealer quotes and change quickly. The feeder list covers Rawalpindi City &amp; Cantt only. Check a real quote before you buy. This is not financial advice.</p>
              <p>Your entries are kept in this browser&apos;s storage so a reload does not lose them; &quot;Reset to example values&quot; removes them. Nothing is sent anywhere.</p>
              <p>Study: <a href="https://github.com/HaseeburRehma/solar-battery-sizing/tree/5efee2fb8cf4cdac3a0f28c022566ba05dcd8e40">solar-battery-sizing</a> (code, sources and full results). Load-shedding schedule: iesco.com.pk. Solar data: PVGIS © European Union.</p>
            </details>
          </section>

          {best && (
            <div className="mobilebar">
              <div className={`mb-text${stale ? " stale" : ""}`}>
                <span className="muted small">{t.best}: <span className="num">{rs(best.npv)}</span></span>
                <b>{label(best.name)}</b>
              </div>
              <a className="btn primary" href="#results">{t.seeAll}</a>
            </div>
          )}
        </>
      )}
    </div>
  );
}
