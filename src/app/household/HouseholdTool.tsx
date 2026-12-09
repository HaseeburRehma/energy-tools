"use client";
import { useMemo, useState } from "react";
import FileDrop from "@/components/FileDrop";
import LineChart from "@/components/LineChart";
import { SUB_NAMES, MIN_CALIBRATION_DAYS, type Day, type DayResult, type Units } from "@/lib/household/model";
import type { HouseholdOut } from "@/lib/compute";
import { errorText, Superseded, useCompute } from "@/lib/useCompute";
import { download, toCsv } from "@/lib/download";

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const f1 = (v: number) => v.toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nice = (iso: string) => { const d = new Date(iso + "T00:00:00Z"); return `${WD[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${d.toLocaleString("en", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}`; };
const r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN);
const SPANS = [[60, "2 months"], [120, "4 months"], [365, "1 year"], [Infinity, "All"]] as const;
type Source = { kind: "file"; name: string; text: string } | { kind: "demo"; name: string };

export default function HouseholdTool() {
  const { run, cancel, busy } = useCompute();
  const [src, setSrc] = useState<Source | null>(null);
  const [out, setOut] = useState<HouseholdOut | null>(null);
  const [err, setErr] = useState("");
  const [col, setCol] = useState<number | undefined>();
  const [units, setUnits] = useState<Units>("kwh");
  const [price, setPrice] = useState("");
  const [cur, setCur] = useState("€");
  const [span, setSpan] = useState<number>(120);
  const [only, setOnly] = useState<"all" | "high" | "low">("all");
  const [shown, setShown] = useState(12);
  const [loading, setLoading] = useState(false);

  async function compute(p: Promise<HouseholdOut>, extraNotes: string[] = []) {
    setErr("");
    try {
      const o = await p;
      setOut({ ...o, notes: [...extraNotes, ...o.notes] }); setShown(12);
    } catch (e) {
      if (e instanceof Superseded) return;
      setOut(null); setErr(errorText(e, "The file could not be read."));
    }
  }

  function openFile(text: string, name: string) {
    setSrc({ kind: "file", name, text }); setCol(undefined); setPrice(""); setOnly("all");
    compute(run("householdCsv", { text, col: undefined, units }));
  }
  function reread(c: number | undefined, u: Units) {
    if (src?.kind !== "file") return;
    compute(run("householdCsv", { text: src.text, col: c, units: u }));
  }

  async function demo() {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/data/household_demo.json");
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      const days: Day[] = d.rows.map((x: (string | number | null)[]) => ({
        date: x[0], total: x[1] ?? NaN,
        parts: { kitchen: x[2] ?? NaN, laundry: x[3] ?? NaN, heater_ac: x[4] ?? NaN, other: x[5] ?? NaN },
      }));
      setSrc({ kind: "demo", name: "Example home near Paris" }); setPrice("0.135"); setCur("€"); setOnly("all");
      await compute(run("householdDays", { days }), ["One home near Paris, Dec 2006 to Nov 2010, with three sub-meters (UCI, CC BY 4.0). Price €0.135 per kWh: France's average household price in late 2010 (Eurostat)."]);
    } catch { setErr("The example data could not be loaded. Check your connection and try again."); }
    setLoading(false);
  }

  function reset() { cancel(); setSrc(null); setOut(null); setErr(""); setPrice(""); }

  const res = out?.res ?? null;
  const p = parseFloat(price.replace(",", "."));
  const hasPrice = Number.isFinite(p) && p > 0;
  const priceBad = price.trim() !== "" && !hasPrice;
  const money = (kwh: number) => (hasPrice ? `${cur}${(kwh * p).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "");

  const view = useMemo(() => (res ? res.slice(-Math.min(span, res.length)) : []), [res, span]);
  const flagged = useMemo(() => (res ? res.filter((d) => d.flag).reverse() : []), [res]);
  const list = only === "all" ? flagged : flagged.filter((d) => d.flag === only);
  const known = useMemo(() => res?.filter((d) => !Number.isNaN(d.total)) ?? [], [res]);
  const ranged = res?.some((d) => !Number.isNaN(d.low) && !Number.isNaN(d.total)) ?? false;
  const last30 = known.slice(-30);
  const highs = flagged.filter((d) => d.flag === "high").length;

  function save() {
    if (!res) return;
    download("household-days.csv", toCsv(
      ["date", "used_kWh", "expected_kWh", "range_low_kWh", "range_high_kWh", "flag", ...(hasPrice ? ["used_cost", "difference_cost"] : [])],
      res.map((d) => [d.date, r2(d.total), r2(d.expected), r2(d.low), r2(d.high), d.flag,
        ...(hasPrice ? [r2(d.total * p), r2((d.total - d.expected) * p)] : [])]),
    ));
  }

  if (!src) {
    return (
      <>
        <div className="start">
          <FileDrop
            disabled={busy || loading}
            hint="Dates or times in one column, readings in another: daily totals, or hourly or 15-minute readings."
            onText={openFile}
          />
          <div className="panel">
            <h2 style={{ fontSize: "1.05rem" }}>No file to hand?</h2>
            <p className="muted small">See what the tool shows with four years of real readings from one home.</p>
            <div className="examples">
              <button type="button" className="example" onClick={demo} disabled={loading}>
                <b>{loading ? "Loading the example…" : "Try the example home"}</b>
                <span>France, 2006–2010, with kitchen, laundry and heating sub-meters</span>
              </button>
            </div>
            <div className="format">
              Where to get your file: most smart-meter apps and supplier websites have an &quot;export&quot; or &quot;download data&quot; button. It should look like this:
              <pre>{"date,kwh\n2026-01-01,11.2\n2026-01-02,9.8"}</pre>
            </div>
          </div>
        </div>
        {(busy || loading) && <p className="busy" style={{ marginTop: 14 }}>Reading the file…</p>}
        {err && <p className="error" role="alert">{err}</p>}
      </>
    );
  }

  return (
    <>
      <div className="sourcebar">
        <div className="src">
          <b title={src.name}>{src.name}</b>
          <span>{busy ? "Calculating…" : res ? `${known.length.toLocaleString("en")} days with readings` : "Not read yet"}</span>
        </div>
        {src.kind === "file" && (
          <label>Readings are
            <select value={units} onChange={(e) => { const u = e.target.value as Units; setUnits(u); reread(col, u); }}>
              <option value="kwh">kWh used in each period</option>
              <option value="wh">Wh used in each period</option>
              <option value="kw">kW, average power</option>
            </select>
          </label>
        )}
        {(out?.cols.length ?? 0) > 1 && (
          <label>Column
            <select value={col ?? out!.cols[0].index} onChange={(e) => { const c = +e.target.value; setCol(c); reread(c, units); }}>
              {out!.cols.map((c) => <option key={c.index} value={c.index}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label style={{ flex: "0 1 200px" }}>Price per kWh
          <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
            <select value={cur} onChange={(e) => setCur(e.target.value)} aria-label="Currency" style={{ width: 76, flex: "none" }}>
              {["€", "£", "$", "Rs ", "CHF "].map((c) => <option key={c} value={c}>{c.trim()}</option>)}
            </select>
            <input type="text" inputMode="decimal" placeholder="0.30" value={price} aria-invalid={priceBad || undefined} onChange={(e) => setPrice(e.target.value)} />
          </span>
        </label>
        <button type="button" onClick={reset}>{src.kind === "file" ? "Open another file" : "Open your own file"}</button>
      </div>
      {priceBad && <p className="field-err" role="alert" style={{ marginTop: 6 }}>Enter the price as a number, for example 0.30.</p>}
      {out && out.notes.length > 0 && <ul className="notes">{out.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {err && <p className="error" role="alert">{err}</p>}

      {res && (
        <section className={`results${busy ? " stale" : ""}`} aria-live="polite" aria-busy={busy}>
          <div className="stats">
            <div className="stat"><div className="v">{f1(known.reduce((a, d) => a + d.total, 0) / Math.max(1, known.length))} kWh</div><div className="k">on an average day</div></div>
            <div className="stat hl"><div className="v">{flagged.length}</div><div className="k">unusual days: {highs} high, {flagged.length - highs} low</div></div>
            {hasPrice
              ? <div className="stat"><div className="v">{money(last30.reduce((a, d) => a + d.total, 0))}</div><div className="k">cost of the last {last30.length} days with readings</div></div>
              : <div className="stat"><div className="v">{f1(last30.reduce((a, d) => a + d.total, 0))} kWh</div><div className="k">used in the last {last30.length} days with readings. Add a price to see the cost.</div></div>}
          </div>

          {!ranged && (
            <p className="note warn">The normal range needs at least {MIN_CALIBRATION_DAYS + 7} days of readings: a week for the first expected value and {MIN_CALIBRATION_DAYS} days to learn from. Expected values are shown; unusual days appear once there is more data.</p>
          )}

          <div className="section-head">
            <h2>Daily use</h2>
            <div className="toggle" role="group" aria-label="Period shown">
              {SPANS.map(([v, l]) => (
                <button key={l} type="button" aria-pressed={span === v} onClick={() => setSpan(v)}>{l}</button>
              ))}
            </div>
          </div>
          <LineChart
            ariaLabel="Daily electricity use with the expected value and normal range"
            labels={view.map((d) => nice(d.date))}
            unit="kWh"
            series={[
              { name: "Used", color: "var(--blue)", values: view.map((d) => d.total) },
              { name: "Expected (average of the 7 days before)", color: "var(--ink-3)", values: view.map((d) => d.expected), dash: true },
            ]}
            bandName="Normal range"
            band={{ low: view.map((d) => d.low), high: view.map((d) => d.high) }}
            markers={view.flatMap((d, i) => (d.flag ? [{ i, color: d.flag === "high" ? "var(--orange)" : "var(--violet)", label: d.flag === "high" ? "Unusually high" : "Unusually low", shape: d.flag === "high" ? "up" as const : "down" as const }] : []))}
          />

          <div className="section-head">
            <h2>Unusual days, newest first</h2>
            <div className="actions">
              {flagged.length > 0 && (
                <div className="toggle" role="group" aria-label="Which unusual days">
                  {([["all", `All ${flagged.length}`], ["high", `High ${highs}`], ["low", `Low ${flagged.length - highs}`]] as const).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={only === k} onClick={() => { setOnly(k); setShown(12); }}>{l}</button>
                  ))}
                </div>
              )}
              <button type="button" onClick={save}>Download all days (CSV)</button>
            </div>
          </div>
          {list.length === 0 ? <p className="muted">{flagged.length === 0 ? "No day fell outside its normal range." : "None of this kind."}</p> : (
            <ul className="list">
              {list.slice(0, shown).map((d) => <UnusualDay key={d.date} d={d} money={money} />)}
            </ul>
          )}
          {list.length > shown && <p style={{ marginTop: 12 }}><button type="button" onClick={() => setShown((s) => s + 24)}>Show more ({list.length - shown} left)</button></p>}

          <details className="method">
            <summary>How this works, and its limits</summary>
            <p>
              <b>Expected use</b> for a day is the average of the 7 days before it (at least 5 must have readings). In the
              study behind this tool, a machine-learning model that also used the weather was not clearly better than this
              simple average on a year it had never seen (average error 4.12 vs 4.36 kWh a day), so the simpler rule is used.
            </p>
            <p>
              <b>The normal range</b> comes from how wrong the expected value was on <i>your own earlier days</i>: the middle 90% of
              those errors, as a share of the expected value. Each day&apos;s range uses only days before it, so it never
              sees the future. It needs {MIN_CALIBRATION_DAYS} earlier days to start.
            </p>
            <p>
              <b>Limits.</b> About 1 normal day in 10 falls outside the range by design, so a flag is a reason to look, not
              proof of a problem. Errors are larger in winter than in summer, so the range is too narrow in winter and too wide
              in summer. Holidays and trips away show up as low days. A home with solar panels behind the meter will look
              very different from one without.
            </p>
            <p>
              Study: <a href="https://github.com/HaseeburRehma/household-energy-forecast/tree/99866df23e8604102bd8e6e0b8b9ff59ad9c9a1e">household-energy-forecast</a> (code, data source and full results).
            </p>
          </details>
        </section>
      )}
    </>
  );
}

function UnusualDay({ d, money }: { d: DayResult; money: (kwh: number) => string }) {
  const diff = d.total - d.expected;
  const pct = (100 * diff) / d.expected;
  const e = d.explanation;
  return (
    <li className="item">
      <div className="item-head">
        <b>{nice(d.date)}</b>
        <span className={`tag ${d.flag}`}>{d.flag === "high" ? "▲ High" : "▼ Low"}, {pct > 0 ? "+" : ""}{pct.toFixed(0)}%{money(1) && <>, {diff > 0 ? "+" : "−"}{money(Math.abs(diff))}</>}</span>
      </div>
      <div>
        Used <b>{f1(d.total)} kWh</b> where {f1(d.expected)} kWh was expected (normal range {f1(d.low)}–{f1(d.high)}).
      </div>
      {e && (
        <div className="why-line">
          {e.part === "none"
            ? "No single part of the home stands out: the change was spread across several."
            : <>Mostly <b>{SUB_NAMES[e.part]}</b>: {e.change > 0 ? "+" : ""}{f1(e.change)} kWh compared with its usual {f1(e.usual[e.part])} kWh on this weekday.</>}
        </div>
      )}
    </li>
  );
}
