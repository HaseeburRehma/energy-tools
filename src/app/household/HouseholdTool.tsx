"use client";
import { useMemo, useState } from "react";
import FileDrop from "@/components/FileDrop";
import LineChart from "@/components/LineChart";
import { analyse, daysFromCsv, SUB_NAMES, MIN_CALIBRATION_DAYS, type Day, type DayResult, type Units } from "@/lib/household/model";
import { readTable } from "@/lib/csv/parse";
import { download, toCsv } from "@/lib/download";

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const f1 = (v: number) => v.toLocaleString("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nice = (iso: string) => { const d = new Date(iso + "T00:00:00Z"); return `${WD[d.getUTCDay()].slice(0, 3)} ${d.getUTCDate()} ${d.toLocaleString("en", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}`; };

export default function HouseholdTool() {
  const [days, setDays] = useState<Day[] | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [source, setSource] = useState("");
  const [raw, setRaw] = useState<string | null>(null);
  const [cols, setCols] = useState<{ index: number; name: string }[]>([]);
  const [col, setCol] = useState<number | undefined>();
  const [units, setUnits] = useState<Units>("kwh");
  const [price, setPrice] = useState("");
  const [cur, setCur] = useState("€");
  const [span, setSpan] = useState(120);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);

  function parse(text: string, c: number | undefined, u: Units) {
    setErr("");
    try {
      const t = readTable(text);
      setCols(t.numericCols.map((i) => ({ index: i, name: t.header[i] })));
      const { days, note } = daysFromCsv(text, { valueCol: c, units: u });
      setDays(days); setNotes(note);
    } catch (e) {
      setDays(null); setNotes([]);
      setErr(e instanceof Error ? e.message : "The file could not be read.");
    }
  }

  async function demo() {
    setBusy(true); setErr("");
    try {
      const d = await (await fetch("/data/household_demo.json")).json();
      setDays(d.rows.map((r: (string | number | null)[]) => ({
        date: r[0], total: r[1] ?? NaN,
        parts: { kitchen: r[2] ?? NaN, laundry: r[3] ?? NaN, heater_ac: r[4] ?? NaN, other: r[5] ?? NaN },
      })));
      setNotes(["Example data: one home near Paris, Dec 2006 to Nov 2010, with three sub-meters (UCI, CC BY 4.0). Price: €0.135 per kWh, France's average household price in the second half of 2010 (Eurostat)."]);
      setSource("Example home (France)"); setRaw(null); setCols([]); setPrice("0.135"); setCur("€");
    } catch { setErr("The example data could not be loaded."); }
    setBusy(false);
  }

  const res = useMemo(() => (days ? analyse(days) : null), [days]);
  const p = parseFloat(price.replace(",", "."));
  const hasPrice = Number.isFinite(p) && p > 0;
  const money = (kwh: number) => (hasPrice ? `${cur}${(kwh * p).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "");

  const view = useMemo(() => (res ? res.slice(-Math.min(span, res.length)) : []), [res, span]);
  const flagged = useMemo(() => (res ? res.filter((d) => d.flag).reverse() : []), [res]);
  const known = res?.filter((d) => !Number.isNaN(d.total)) ?? [];
  const ranged = res?.filter((d) => !Number.isNaN(d.low) && !Number.isNaN(d.total)) ?? [];
  const last30 = known.slice(-30);

  function save() {
    if (!res) return;
    download("household-days.csv", toCsv(
      ["date", "used_kWh", "expected_kWh", "range_low_kWh", "range_high_kWh", "flag", ...(hasPrice ? ["used_cost", "difference_cost"] : [])],
      res.map((d) => [d.date, r2(d.total), r2(d.expected), r2(d.low), r2(d.high), d.flag,
        ...(hasPrice ? [r2(d.total * p), r2((d.total - d.expected) * p)] : [])]),
    ));
  }

  return (
    <>
      <div className="grid2">
        <div>
          <FileDrop
            hint="One column of dates or times and one of readings: daily totals, or hourly or 15-minute readings (added up into days)."
            onText={(text, name) => { setRaw(text); setSource(name); setCol(undefined); setPrice(""); parse(text, undefined, units); }}
          />
          <p style={{ marginTop: 12 }}>
            <button type="button" onClick={demo} disabled={busy}>{busy ? "Loading…" : "Try the example home"}</button>
          </p>
        </div>
        <div className="card">
          <div className="fields">
            <label>Readings are
              <select value={units} onChange={(e) => { const u = e.target.value as Units; setUnits(u); if (raw) parse(raw, col, u); }} disabled={!raw}>
                <option value="kwh">kWh used in each period</option>
                <option value="wh">Wh used in each period</option>
                <option value="kw">kW, average power</option>
              </select>
            </label>
            {cols.length > 1 && (
              <label>Column
                <select value={col ?? cols[0].index} onChange={(e) => { const c = +e.target.value; setCol(c); if (raw) parse(raw, c, units); }}>
                  {cols.map((c) => <option key={c.index} value={c.index}>{c.name}</option>)}
                </select>
              </label>
            )}
            <label>Price per kWh (optional)
              <input type="text" inputMode="decimal" placeholder="e.g. 0.30" value={price} onChange={(e) => setPrice(e.target.value)} />
            </label>
            <label>Currency
              <select value={cur} onChange={(e) => setCur(e.target.value)}>
                {["€", "£", "$", "Rs ", "CHF "].map((c) => <option key={c} value={c}>{c.trim()}</option>)}
              </select>
            </label>
          </div>
          <p className="muted" style={{ fontSize: "0.88rem", margin: "10px 0 0" }}>
            Without a price, everything is shown in kWh only. Your file stays on this device.
          </p>
        </div>
      </div>

      {err && <p className="error" role="alert">{err}</p>}

      {res && (
        <section aria-live="polite">
          <h2>{source}</h2>
          {notes.map((n) => <p key={n} className="muted" style={{ margin: "0 0 4px" }}>{n}</p>)}
          <div className="stats">
            <div className="stat"><div className="v">{known.length.toLocaleString("en")}</div><div className="k">days with readings</div></div>
            <div className="stat"><div className="v">{f1(known.reduce((a, d) => a + d.total, 0) / Math.max(1, known.length))}</div><div className="k">kWh on an average day</div></div>
            <div className="stat"><div className="v">{flagged.length}</div><div className="k">unusual days ({flagged.filter((d) => d.flag === "high").length} high, {flagged.filter((d) => d.flag === "low").length} low)</div></div>
            {hasPrice && <div className="stat"><div className="v">{money(last30.reduce((a, d) => a + d.total, 0))}</div><div className="k">cost of the last {last30.length} days with readings</div></div>}
          </div>

          {ranged.length === 0 && (
            <p className="note warn">The range needs at least {MIN_CALIBRATION_DAYS + 7} days of readings: a week to make the first expected value and {MIN_CALIBRATION_DAYS} days of errors to learn from. Expected values are shown; unusual days will appear with more data.</p>
          )}

          <div className="row" style={{ justifyContent: "space-between", marginTop: 20 }}>
            <h3 style={{ margin: 0 }}>Daily use</h3>
            <div className="toggle" role="group" aria-label="Period shown">
              {[[60, "2 months"], [120, "4 months"], [365, "1 year"], [100000, "All"]].map(([v, l]) => (
                <button key={v} type="button" aria-pressed={span === v} onClick={() => setSpan(v as number)}>{l}</button>
              ))}
            </div>
          </div>
          <LineChart
            ariaLabel="Daily electricity use with the expected value and range"
            labels={view.map((d) => nice(d.date))}
            unit="kWh"
            series={[
              { name: "Used", color: "var(--blue)", values: view.map((d) => d.total) },
              { name: "Expected (average of the 7 days before)", color: "var(--ink-3)", values: view.map((d) => d.expected), dash: true },
            ]}
            band={{ low: view.map((d) => d.low), high: view.map((d) => d.high) }}
            markers={view.flatMap((d, i) => (d.flag ? [{ i, color: d.flag === "high" ? "var(--orange)" : "var(--violet)", label: d.flag === "high" ? "Unusually high" : "Unusually low", shape: d.flag === "high" ? "up" as const : "down" as const }] : []))}
          />

          <div className="row" style={{ justifyContent: "space-between", marginTop: 24 }}>
            <h3 style={{ margin: 0 }}>Unusual days, newest first</h3>
            <button type="button" onClick={save}>Download all days (CSV)</button>
          </div>
          {flagged.length === 0 ? <p className="muted">No day fell outside its range.</p> : (
            <ul className="list" style={{ marginTop: 12 }}>
              {(showAll ? flagged : flagged.slice(0, 12)).map((d) => <UnusualDay key={d.date} d={d} money={money} />)}
            </ul>
          )}
          {flagged.length > 12 && !showAll && <p><button type="button" onClick={() => setShowAll(true)}>Show all {flagged.length}</button></p>}

          <details>
            <summary>How this works, and its limits</summary>
            <p>
              <b>Expected use</b> for a day is the average of the 7 days before it (at least 5 must have readings). In the
              study behind this tool, a machine-learning model that also used the weather was not clearly better than this
              simple average on a year it had never seen (average error 4.12 vs 4.36 kWh a day), so the simpler rule is used.
            </p>
            <p>
              <b>The range</b> comes from how wrong the expected value was on <i>your own earlier days</i>: the middle 90% of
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

const r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN);

function UnusualDay({ d, money }: { d: DayResult; money: (kwh: number) => string }) {
  const diff = d.total - d.expected;
  const pct = (100 * diff) / d.expected;
  const e = d.explanation;
  return (
    <li>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b>{nice(d.date)}</b>
        <span className={`tag ${d.flag}`}>{d.flag === "high" ? "▲ unusually high" : "▼ unusually low"}</span>
      </div>
      <div>
        Used <b>{f1(d.total)} kWh</b>, where {f1(d.expected)} kWh was expected (usual range {f1(d.low)}–{f1(d.high)}):{" "}
        {pct > 0 ? "+" : ""}{pct.toFixed(0)}%{money(1) && <>, {diff > 0 ? "+" : "−"}{money(Math.abs(diff))}</>}.
      </div>
      {e && (
        <div className="muted" style={{ fontSize: "0.92rem", marginTop: 4 }}>
          {e.part === "none"
            ? "No single part of the home stands out: the change was spread across several."
            : <>Mostly <b>{SUB_NAMES[e.part]}</b>: {e.change > 0 ? "+" : ""}{f1(e.change)} kWh compared with its usual {f1(e.usual[e.part])} kWh on this weekday.</>}
        </div>
      )}
    </li>
  );
}
