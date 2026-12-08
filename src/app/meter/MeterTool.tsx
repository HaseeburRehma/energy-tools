"use client";
import { useMemo, useState } from "react";
import FileDrop from "@/components/FileDrop";
import LineChart from "@/components/LineChart";
import { CHECKS, NAMES, MEANING, TODO, hourlyFromCsv, nanstd, reasons, stretches, fmtHour, type Check, type Stretch, type Units } from "@/lib/meter/model";
import { download, toCsv } from "@/lib/download";

const HOUR = 3_600_000, DAY = 86_400_000;
const DEMOS = [
  ["Eagle_education_Norah", "School building with a few faults (BDG2 Eagle_education_Norah)"],
  ["Lamb_education_Hubert", "School building with many flags (BDG2 Lamb_education_Hubert)"],
  ["Hog_office_Gustavo", "Office whose use rose 8× in 2016 (BDG2 Hog_office_Gustavo)"],
] as const;
const dlabel = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const hlabel = (ms: number) => `${new Date(ms).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })} ${fmtHour(ms)}:00`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

interface Data { start: number; y: Float64Array; name: string; note: string[] }

export default function MeterTool() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [raw, setRaw] = useState<{ text: string; name: string } | null>(null);
  const [cols, setCols] = useState<{ index: number; name: string }[]>([]);
  const [col, setCol] = useState<number | undefined>();
  const [units, setUnits] = useState<Units>("kwh");
  const [focus, setFocus] = useState<Stretch | null>(null);
  const [busy, setBusy] = useState(false);

  function parse(text: string, name: string, c: number | undefined, u: Units) {
    setErr(""); setFocus(null);
    try {
      const r = hourlyFromCsv(text, { valueCol: c, units: u });
      setCols(r.columns);
      setData({ start: r.start, y: r.y, name: `${name} (${r.column})`, note: r.note });
    } catch (e) {
      setData(null);
      setErr(e instanceof Error ? e.message : "The file could not be read.");
    }
  }

  async function demo(key: string, label: string) {
    setBusy(true); setErr(""); setFocus(null);
    try {
      const d = await (await fetch("/data/meter_demo.json")).json();
      const y = Float64Array.from(d.meters[key], (v: number | null) => (v === null ? NaN : v));
      setData({ start: Date.UTC(2016, 0, 1), y, name: label, note: ["Example data: Building Data Genome 2 (Miller et al. 2020, CC BY 4.0), hourly electricity, 2016–2017, local time."] });
      setRaw(null); setCols([]);
    } catch { setErr("The example data could not be loaded."); }
    setBusy(false);
  }

  const out = useMemo(() => {
    if (!data) return null;
    const { y, start } = data;
    const { masks, pred, scale } = reasons(y, nanstd(y));
    const st = stretches(masks, y, pred, start);
    const n = y.length;
    const any = new Uint8Array(n);
    for (const k of CHECKS) for (let i = 0; i < n; i++) any[i] |= masks[k][i];
    const byCheck = Object.fromEntries(CHECKS.map((k) => [k, masks[k].reduce((a, b) => a + b, 0)])) as Record<Check, number>;
    const valid = y.reduce((a, v) => a + (Number.isNaN(v) ? 0 : 1), 0);
    const flagged = any.reduce((a, b) => a + b, 0);
    // daily totals for the overview chart (days with fewer than 20 hours are left blank)
    const nd = Math.ceil(n / 24);
    const d0 = Math.floor(start / DAY) * DAY, off = (start - d0) / HOUR;
    const daily: number[] = [], dflag: boolean[] = [], dlabels: string[] = [];
    for (let k = 0; k < nd + 1; k++) {
      let s = 0, c = 0, f = false;
      for (let h = 0; h < 24; h++) { const i = k * 24 + h - off; if (i < 0 || i >= n) continue; if (!Number.isNaN(y[i])) { s += y[i]; c++; } if (any[i]) f = true; }
      if (k * 24 - off >= n) break;
      daily.push(c >= 20 ? (s * 24) / c : NaN); dflag.push(f); dlabels.push(dlabel(d0 + k * DAY));
    }
    return { masks, pred, scale, st, any, byCheck, valid, flagged, daily, dflag, dlabels };
  }, [data]);

  const zoom = useMemo(() => {
    if (!data || !out || !focus) return null;
    const a = Math.max(0, focus.start - 72), b = Math.min(data.y.length, focus.end + 72);
    const idx = Array.from({ length: b - a }, (_, j) => a + j);
    return {
      labels: idx.map((i) => hlabel(data.start + i * HOUR)),
      y: idx.map((i) => data.y[i]),
      pred: idx.map((i) => out.pred[i]),
      markers: idx.flatMap((i, j) => (out.any[i] ? [{ i: j, color: "var(--orange)", label: "Flagged hour", shape: "dot" as const }] : [])),
    };
  }, [data, out, focus]);

  function saveCsv() {
    if (!data || !out) return;
    const rows: unknown[][] = [];
    for (let i = 0; i < data.y.length; i++) {
      const t = new Date(data.start + i * HOUR).toISOString().slice(0, 16).replace("T", " ");
      rows.push([t, data.y[i], Number.isNaN(out.pred[i]) ? "" : Math.round(out.pred[i] * 100) / 100, CHECKS.filter((k) => out.masks[k][i]).join(" ")]);
    }
    download("meter-check.csv", toCsv(["hour", "kWh", "expected_kWh", "flags"], rows));
  }

  function saveReport() {
    if (!data || !out) return;
    const L = [`Meter check: ${data.name}`, "", `${out.flagged} of ${out.valid.toLocaleString("en")} hours flagged (${((100 * out.flagged) / Math.max(1, out.valid)).toFixed(1)}%), in ${out.st.length} stretches.`, ""];
    for (const k of CHECKS) if (out.byCheck[k]) L.push(`${cap(NAMES[k])}: ${out.byCheck[k]} hours. ${MEANING[k]}. What to check: ${TODO[k]}`);
    L.push("", "Flagged stretches:");
    for (const s of out.st) L.push(`- ${s.when} (${s.hours} h), ${NAMES[s.main]}. ${s.text}`);
    L.push("", "Flags are a reason to look, not proof of a fault. Made with the meter check at energy tools (calculated in the browser).");
    download("meter-check-report.txt", L.join("\n"), "text/plain");
  }

  const top = out ? CHECKS.filter((k) => out.byCheck[k]).sort((a, b) => out.byCheck[b] - out.byCheck[a])[0] : undefined;
  const longest = out ? [...out.st].sort((a, b) => b.hours - a.hours).slice(0, 25).sort((a, b) => a.start - b.start) : [];

  return (
    <>
      <div className="grid2">
        <FileDrop
          hint="One column of dates and times, one of readings. Hourly, 30-, 15- or 5-minute readings (combined into hours). Up to 5 years."
          onText={(text, name) => { setRaw({ text, name }); setCol(undefined); parse(text, name, undefined, units); }}
        />
        <div className="card">
          <p style={{ marginTop: 0 }}><b>Or try an example meter</b></p>
          <div className="row" style={{ flexDirection: "column", alignItems: "stretch" }}>
            {DEMOS.map(([k, l]) => <button key={k} type="button" disabled={busy} onClick={() => demo(k, l)}>{l}</button>)}
          </div>
          <div className="fields" style={{ marginTop: 14 }}>
            <label>Readings are
              <select value={units} disabled={!raw} onChange={(e) => { const u = e.target.value as Units; setUnits(u); if (raw) parse(raw.text, raw.name, col, u); }}>
                <option value="kwh">kWh used in each period</option>
                <option value="wh">Wh used in each period</option>
                <option value="kw">kW, average power</option>
              </select>
            </label>
            {cols.length > 1 && (
              <label>Column
                <select value={col ?? cols[0].index} onChange={(e) => { const c = +e.target.value; setCol(c); if (raw) parse(raw.text, raw.name, c, units); }}>
                  {cols.map((c) => <option key={c.index} value={c.index}>{c.name}</option>)}
                </select>
              </label>
            )}
          </div>
        </div>
      </div>

      {err && <p className="error" role="alert">{err}</p>}

      {data && out && (
        <section aria-live="polite">
          <h2>{data.name}</h2>
          {data.note.map((n) => <p key={n} className="muted" style={{ margin: "0 0 4px" }}>{n}</p>)}
          <div className="stats">
            <div className="stat"><div className="v">{out.valid.toLocaleString("en")}</div><div className="k">hours with a reading</div></div>
            <div className="stat"><div className="v">{out.flagged.toLocaleString("en")}</div><div className="k">hours flagged ({((100 * out.flagged) / Math.max(1, out.valid)).toFixed(1)}%)</div></div>
            <div className="stat"><div className="v">{out.st.length}</div><div className="k">flagged stretches</div></div>
          </div>
          {out.scale.every((v) => Number.isNaN(v)) && <p className="note warn">Less than about 5 weeks of readings: only the four rules ran. The &quot;far from expected&quot; checks need 4 earlier weeks to compare with.</p>}
          {top && <p>Most flagged hours come from the <b>{NAMES[top]}</b> check. What to check first: {TODO[top]}</p>}

          {out.byCheck && CHECKS.some((k) => out.byCheck[k]) && (
            <div className="tablewrap">
              <table>
                <thead><tr><th>Check</th><th className="n">Hours</th><th>What it means</th></tr></thead>
                <tbody>{CHECKS.filter((k) => out.byCheck[k]).map((k) => <tr key={k}><td>{cap(NAMES[k])}</td><td className="n">{out.byCheck[k].toLocaleString("en")}</td><td>{MEANING[k]}</td></tr>)}</tbody>
              </table>
            </div>
          )}

          <h3>Daily use, with flagged days marked</h3>
          <LineChart
            ariaLabel="Daily use from the meter, flagged days marked"
            labels={out.dlabels} unit="kWh/day" fmt={(v) => v.toLocaleString("en", { maximumFractionDigits: 0 })}
            series={[{ name: "Daily use", color: "var(--blue)", values: out.daily }]}
            markers={out.dflag.flatMap((f, i) => (f ? [{ i, color: "var(--orange)", label: "Day with a flag", shape: "dot" as const }] : []))}
          />

          <div className="row" style={{ justifyContent: "space-between", marginTop: 24 }}>
            <h3 style={{ margin: 0 }}>{out.st.length > longest.length ? `The ${longest.length} longest flagged stretches` : "Flagged stretches"}</h3>
            <div className="row">
              <button type="button" onClick={saveReport}>Download report (text)</button>
              <button type="button" onClick={saveCsv}>Download all hours (CSV)</button>
            </div>
          </div>
          {longest.length === 0 ? <p className="muted">Nothing was flagged.</p> : (
            <ul className="list" style={{ marginTop: 12 }}>
              {longest.map((s) => (
                <li key={s.start}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <b>{s.when}</b>
                    <span className="tag">{s.hours} h · {NAMES[s.main]}</span>
                  </div>
                  <div>{s.text}{Object.keys(s.checks).length > 1 && <span className="muted"> Also: {(Object.keys(s.checks) as Check[]).filter((k) => k !== s.main).map((k) => NAMES[k]).join(", ")}.</span>}</div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <button type="button" onClick={() => setFocus(focus?.start === s.start ? null : s)} aria-expanded={focus?.start === s.start}>
                      {focus?.start === s.start ? "Hide the hours" : "Show the hours"}
                    </button>
                  </div>
                  {focus?.start === s.start && zoom && (
                    <LineChart
                      ariaLabel="Hourly readings around this stretch"
                      labels={zoom.labels} unit="kWh"
                      series={[{ name: "Reading", color: "var(--blue)", values: zoom.y }, { name: "Expected (same hour, previous 8 weeks)", color: "var(--ink-3)", values: zoom.pred, dash: true }]}
                      markers={zoom.markers}
                      height={240}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}

          <details>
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
