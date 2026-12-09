"use client";
import { useMemo, useState } from "react";
import FileDrop from "@/components/FileDrop";
import LineChart from "@/components/LineChart";
import { CHECKS, NAMES, MEANING, TODO, fmtHour, type Check, type Stretch, type Units } from "@/lib/meter/model";
import type { MeterOut } from "@/lib/compute";
import { errorText, Superseded, useCompute } from "@/lib/useCompute";
import { download, toCsv } from "@/lib/download";

const HOUR = 3_600_000, DAY = 86_400_000;
const DEMOS = [
  ["Eagle_education_Norah", "School building with a few faults", "BDG2 Eagle_education_Norah, 2016–2017"],
  ["Lamb_education_Hubert", "School building with many flags", "BDG2 Lamb_education_Hubert, 2016–2017"],
  ["Hog_office_Gustavo", "Office whose use rose 8× in 2016", "BDG2 Hog_office_Gustavo, 2016–2017"],
] as const;
const dlabel = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const hlabel = (ms: number) => `${new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })} ${fmtHour(ms)}:00`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const pct = (a: number, b: number) => ((100 * a) / Math.max(1, b)).toFixed(1);
type Source = { kind: "file"; name: string; text: string } | { kind: "demo"; name: string };

export default function MeterTool() {
  const { run, cancel, busy } = useCompute();
  const [src, setSrc] = useState<Source | null>(null);
  const [out, setOut] = useState<MeterOut | null>(null);
  const [err, setErr] = useState("");
  const [col, setCol] = useState<number | undefined>();
  const [units, setUnits] = useState<Units>("kwh");
  const [focus, setFocus] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);

  async function compute(p: Promise<MeterOut>) {
    setErr(""); setFocus(null); setShowAll(false);
    try { setOut(await p); }
    catch (e) {
      if (e instanceof Superseded) return;
      setOut(null); setErr(errorText(e, "The file could not be read."));
    }
  }
  function openFile(text: string, name: string) {
    setSrc({ kind: "file", name, text }); setCol(undefined);
    compute(run("meterCsv", { text, col: undefined, units }));
  }
  function reread(c: number | undefined, u: Units) {
    if (src?.kind === "file") compute(run("meterCsv", { text: src.text, col: c, units: u }));
  }
  async function demo(key: string, label: string) {
    setLoading(true); setErr("");
    try {
      const r = await fetch("/data/meter_demo.json");
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      const y = Float64Array.from(d.meters[key], (v: number | null) => (v === null ? NaN : v));
      setSrc({ kind: "demo", name: label });
      await compute(run("meterSeries", { y, start: Date.UTC(2016, 0, 1), note: ["Building Data Genome 2 (Miller et al. 2020, CC BY 4.0): hourly electricity, 2016–2017, local time."] }));
    } catch { setErr("The example data could not be loaded. Check your connection and try again."); }
    setLoading(false);
  }
  function reset() { cancel(); setSrc(null); setOut(null); setErr(""); }

  const dlabels = useMemo(() => (out ? out.daily.map((_, k) => dlabel(out.dstart + k * DAY)) : []), [out]);
  const zoom = useMemo(() => {
    if (!out || focus === null) return null;
    const s = out.st.find((x) => x.start === focus);
    if (!s) return null;
    const a = Math.max(0, s.start - 72), b = Math.min(out.y.length, s.end + 72);
    const idx = Array.from({ length: b - a }, (_, j) => a + j);
    return {
      labels: idx.map((i) => hlabel(out.start + i * HOUR)),
      y: idx.map((i) => out.y[i]),
      pred: idx.map((i) => out.pred[i]),
      markers: idx.flatMap((i, j) => (out.any[i] ? [{ i: j, color: "var(--orange)", label: "Flagged hour", shape: "dot" as const }] : [])),
    };
  }, [out, focus]);

  const name = src ? (src.kind === "file" && out?.column ? `${src.name} (${out.column})` : src.name) : "";

  function saveCsv() {
    if (!out) return;
    const rows: unknown[][] = [];
    for (let i = 0; i < out.y.length; i++) {
      const t = new Date(out.start + i * HOUR).toISOString().slice(0, 16).replace("T", " ");
      rows.push([t, out.y[i], Number.isNaN(out.pred[i]) ? "" : Math.round(out.pred[i] * 100) / 100, CHECKS.filter((k) => out.masks[k][i]).join(" ")]);
    }
    download("meter-check.csv", toCsv(["hour", "kWh", "expected_kWh", "flags"], rows));
  }
  function saveReport() {
    if (!out) return;
    const L = [`Meter check: ${name}`, "", `${out.flagged} of ${out.valid.toLocaleString("en")} hours flagged (${pct(out.flagged, out.valid)}%), in ${out.st.length} stretches.`, ""];
    for (const k of CHECKS) if (out.byCheck[k]) L.push(`${cap(NAMES[k])}: ${out.byCheck[k]} hours. ${MEANING[k]}. What to check: ${TODO[k]}`);
    L.push("", "Flagged stretches:");
    for (const s of out.st) L.push(`- ${s.when} (${s.hours} h), ${NAMES[s.main]}. ${s.text}`);
    L.push("", "Flags are a reason to look, not proof of a fault. Made with the meter check at energy tools (calculated in the browser).");
    download("meter-check-report.txt", L.join("\n"), "text/plain");
  }

  if (!src) {
    return (
      <>
        <div className="start">
          <FileDrop
            disabled={busy || loading}
            hint="Dates and times in one column, readings in another. Hourly, 30-, 15- or 5-minute readings, up to 5 years."
            onText={openFile}
          />
          <div className="panel">
            <h2 style={{ fontSize: "1.05rem" }}>Or try an example meter</h2>
            <p className="muted small">Two years of real hourly readings from university buildings.</p>
            <div className="examples">
              {DEMOS.map(([k, l, sub]) => (
                <button key={k} type="button" className="example" disabled={loading} onClick={() => demo(k, l)}>
                  <b>{l}</b><span>{sub}</span>
                </button>
              ))}
            </div>
            <div className="format">
              Expected format:
              <pre>{"timestamp,kwh\n2026-01-01 00:00,4.2\n2026-01-01 01:00,3.9"}</pre>
            </div>
          </div>
        </div>
        {(busy || loading) && <p className="busy" style={{ marginTop: 14 }}>Checking the readings…</p>}
        {err && <p className="error" role="alert">{err}</p>}
      </>
    );
  }

  const top = out ? CHECKS.filter((k) => out.byCheck[k]).sort((a, b) => out.byCheck[b] - out.byCheck[a])[0] : undefined;
  const longest = out ? [...out.st].sort((a, b) => b.hours - a.hours).slice(0, 25).sort((a, b) => a.start - b.start) : [];
  const shown: Stretch[] = showAll && out ? out.st : longest;

  return (
    <>
      <div className="sourcebar">
        <div className="src">
          <b title={name}>{name}</b>
          <span>{busy ? "Checking…" : out ? `${out.valid.toLocaleString("en")} hours with a reading` : "Not read yet"}</span>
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
        <button type="button" onClick={reset}>{src.kind === "file" ? "Open another file" : "Choose another meter"}</button>
      </div>
      {out && out.note.length > 0 && <ul className="notes">{out.note.map((n) => <li key={n}>{n}</li>)}</ul>}
      {err && <p className="error" role="alert">{err}</p>}

      {out && (
        <section className={`results${busy ? " stale" : ""}`} aria-live="polite" aria-busy={busy}>
          <div className="stats">
            <div className="stat hl"><div className="v">{out.flagged.toLocaleString("en")}</div><div className="k">hours flagged ({pct(out.flagged, out.valid)}% of {out.valid.toLocaleString("en")})</div></div>
            <div className="stat"><div className="v">{out.st.length}</div><div className="k">flagged stretches</div></div>
            <div className="stat"><div className="v t">{top ? cap(NAMES[top]) : "None"}</div><div className="k">{top ? "check behind most flags" : "nothing was flagged"}</div></div>
          </div>
          {out.scale.every((v) => Number.isNaN(v)) && <p className="note warn">Less than about 5 weeks of readings: only the four rules ran. The &quot;far from expected&quot; checks need 4 earlier weeks to compare with.</p>}
          {top && <p className="callout"><b>Check first:</b> {TODO[top]}</p>}

          {CHECKS.some((k) => out.byCheck[k]) && (
            <div className="tablewrap">
              <table className="stack">
                <thead><tr><th>Check</th><th className="n">Hours</th><th>What it means</th></tr></thead>
                <tbody>{CHECKS.filter((k) => out.byCheck[k]).map((k) => <tr key={k}><td>{cap(NAMES[k])}</td><td className="n" data-label="Hours">{out.byCheck[k].toLocaleString("en")}</td><td data-label="Means" style={{ whiteSpace: "normal" }}>{MEANING[k]}</td></tr>)}</tbody>
              </table>
            </div>
          )}

          <div className="section-head"><h2>Daily use, flagged days marked</h2></div>
          <LineChart
            ariaLabel="Daily use from the meter, flagged days marked"
            labels={dlabels} unit="kWh/day" fmt={(v) => v.toLocaleString("en", { maximumFractionDigits: 0 })}
            series={[{ name: "Daily use", color: "var(--blue)", values: out.daily }]}
            markers={out.dflag.flatMap((f, i) => (f ? [{ i, color: "var(--orange)", label: "Day with a flag", shape: "dot" as const }] : []))}
          />

          <div className="section-head">
            <h2>{showAll || out.st.length <= longest.length ? `All ${out.st.length} flagged stretches` : `The ${longest.length} longest flagged stretches`}</h2>
            <div className="actions">
              <button type="button" onClick={saveReport}>Download report</button>
              <button type="button" onClick={saveCsv}>Download all hours (CSV)</button>
            </div>
          </div>
          {shown.length === 0 ? <p className="muted">Nothing was flagged.</p> : (
            <ul className="list">
              {shown.map((s) => {
                const open = focus === s.start;
                return (
                  <li key={s.start} className="item">
                    <div className="item-head">
                      <b>{s.when}</b>
                      <span className="tag high">{s.hours} h, {NAMES[s.main]}</span>
                    </div>
                    <div>{s.text}{Object.keys(s.checks).length > 1 && <span className="muted"> Also: {(Object.keys(s.checks) as Check[]).filter((k) => k !== s.main).map((k) => NAMES[k]).join(", ")}.</span>}</div>
                    <button type="button" className="ghost" style={{ marginTop: 4, marginInlineStart: -8 }} onClick={() => setFocus(open ? null : s.start)} aria-expanded={open}>
                      {open ? "Hide the hours" : "Show the hours"}
                    </button>
                    {open && zoom && (
                      <LineChart
                        ariaLabel="Hourly readings around this stretch"
                        labels={zoom.labels} unit="kWh"
                        series={[{ name: "Reading", color: "var(--blue)", values: zoom.y }, { name: "Expected (same hour, previous 8 weeks)", color: "var(--ink-3)", values: zoom.pred, dash: true }]}
                        markers={zoom.markers}
                        height={240}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!showAll && out.st.length > longest.length && <p style={{ marginTop: 12 }}><button type="button" onClick={() => setShowAll(true)}>Show all {out.st.length} stretches in date order</button></p>}

          <details className="method">
            <summary>How this works, and its limits</summary>
            <p><b>Four rules</b>, exactly as in the study: any negative reading; any reading of exactly 0; a value that stays the same (within 0.1% of the meter&apos;s spread) for 12 hours or more; and a one-hour spike, where the hour jumps away from both neighbours in the same direction by more than 8 times the usual hour-to-hour change in the surrounding week.</p>
            <p><b>Far from expected.</b> Each hour is compared with the median of the same weekday and hour in the previous 8 weeks (at least 4 of them known). The typical miss is also measured over the previous 8 weeks. An hour is flagged if it is more than 5 typical misses away; a stretch is flagged if, over 24 hours, it is on average more than 6 away. The study compared each hour with a fixed profile from the year before; this tool uses the previous 8 weeks instead, because a building&apos;s use can change for good (one example meter rose about 8 times during 2016) and a fixed profile would then flag everything after the change.</p>
            <p><b>Clock changes.</b> Timestamps are read as local clock time. A spike in the night the clocks go back (Europe or US) usually means two hours were logged as one, and the report says so.</p>
            <p><b>Limits.</b> In the study, on clean data about 1 normal hour in 100 was flagged on a typical building, and slow drifts and small shifts were often missed. A flag is a reason to look, not proof of a fault. Nobody has checked the example flags on site.</p>
            <p>Study: <a href="https://github.com/HaseeburRehma/meter-data-quality/tree/523c8364b05c9f0a7f1c203903ebb892c183b7d7">meter-data-quality</a> (code, data source and full results).</p>
          </details>
        </section>
      )}
    </>
  );
}
