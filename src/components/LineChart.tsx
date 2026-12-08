"use client";
import { useMemo, useRef, useState } from "react";

export interface Series { name: string; color: string; values: number[]; dash?: boolean }
export interface Marker { i: number; color: string; label: string; shape?: "up" | "down" | "dot" }

const W = 760, H = 280, L = 52, R = 12, T = 10, B = 28;

function niceTicks(lo: number, hi: number, n = 5) {
  if (!(hi > lo)) { hi = lo + 1; }
  const step0 = (hi - lo) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0)!;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toPrecision(10));
  return out;
}

/** Line chart with an optional shaded range, markers, and a crosshair tooltip. One y-axis only. */
export default function LineChart({ labels, series, band, markers = [], unit, bandName = "Expected range", fmt = (v: number) => v.toFixed(1), height = H, ariaLabel }:
  { labels: string[]; series: Series[]; band?: { low: number[]; high: number[] }; markers?: Marker[]; unit: string; bandName?: string; fmt?: (v: number) => string; height?: number; ariaLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const n = labels.length;
  const h = height;
  const { y, ticks, x, paths, bandPath } = useMemo(() => {
    const vals: number[] = [];
    for (const s of series) for (const v of s.values) if (Number.isFinite(v)) vals.push(v);
    if (band) for (const a of [band.low, band.high]) for (const v of a) if (Number.isFinite(v)) vals.push(v);
    let lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
    if (!vals.length) { lo = 0; hi = 1; }
    const ticks = niceTicks(lo, hi);
    lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
    const x = (i: number) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
    const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (h - T - B);
    const line = (vs: number[]) => {
      let d = "", pen = false;
      vs.forEach((v, i) => { if (Number.isFinite(v)) { d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; } else pen = false; });
      return d;
    };
    let bandPath = "";
    if (band) {
      let seg: number[] = [];
      const flush = () => {
        if (seg.length > 1) bandPath += "M" + seg.map((i) => `${x(i).toFixed(1)},${y(band.high[i]).toFixed(1)}`).join("L") + "L" + [...seg].reverse().map((i) => `${x(i).toFixed(1)},${y(band.low[i]).toFixed(1)}`).join("L") + "Z";
        seg = [];
      };
      for (let i = 0; i < n; i++) { if (Number.isFinite(band.low[i]) && Number.isFinite(band.high[i])) seg.push(i); else flush(); }
      flush();
    }
    return { y, ticks, x, paths: series.map((s) => line(s.values)), bandPath };
  }, [series, band, n, h]);

  const xTicks = useMemo(() => {
    const k = Math.min(6, n);
    return Array.from({ length: k }, (_, j) => Math.round((j * (n - 1)) / Math.max(1, k - 1)));
  }, [n]);

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - L) / (W - L - R)) * (n - 1));
    setHover(i >= 0 && i < n ? i : null);
  }
  const tipLeft = hover === null ? 0 : (x(hover) / W) * 100;
  return (
    <div className="chart" ref={box}>
      <div className="legend" aria-hidden="true">
        {series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}
        {band && <span><i style={{ background: "var(--band)" }} />{bandName}</span>}
        {[...new Map(markers.map((m) => [m.label, m])).values()].map((m) => <span key={m.label}><i style={{ background: m.color, borderRadius: 99 }} />{m.label}</span>)}
      </div>
      <svg viewBox={`0 0 ${W} ${h}`} role="img" aria-label={ariaLabel} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={1} />
            <text x={L - 8} y={y(t) + 4} fontSize={11} textAnchor="end" fill="var(--ink-3)">{t.toLocaleString("en")}</text>
          </g>
        ))}
        <text x={4} y={T + 4} fontSize={11} fill="var(--ink-3)">{unit}</text>
        {xTicks.map((i) => <text key={i} x={x(i)} y={h - 8} fontSize={11} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fill="var(--ink-3)">{labels[i]}</text>)}
        {bandPath && <path d={bandPath} fill="var(--band)" stroke="none" />}
        {series.map((s, k) => <path key={s.name} d={paths[k]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash ? "5 4" : undefined} />)}
        {markers.map((m) => {
          const v = series[0]?.values[m.i];
          if (!Number.isFinite(v)) return null;
          const cx = x(m.i), cy = y(v);
          return m.shape === "up" ? <path key={`${m.i}${m.label}`} d={`M${cx},${cy - 6}L${cx + 5},${cy + 3}L${cx - 5},${cy + 3}Z`} fill={m.color} stroke="var(--raised)" strokeWidth={1.5} />
            : m.shape === "down" ? <path key={`${m.i}${m.label}`} d={`M${cx},${cy + 6}L${cx + 5},${cy - 3}L${cx - 5},${cy - 3}Z`} fill={m.color} stroke="var(--raised)" strokeWidth={1.5} />
            : <circle key={`${m.i}${m.label}`} cx={cx} cy={cy} r={4} fill={m.color} stroke="var(--raised)" strokeWidth={1.5} />;
        })}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={h - B} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="3 3" />}
        {hover !== null && series.map((s) => Number.isFinite(s.values[hover]) && <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r={4} fill={s.color} stroke="var(--raised)" strokeWidth={2} />)}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `calc(${tipLeft}% ${tipLeft > 60 ? "- 12px" : "+ 12px"})`, top: 30, transform: tipLeft > 60 ? "translateX(-100%)" : undefined }}>
          <b>{labels[hover]}</b>
          {series.map((s) => <div key={s.name}>{s.name}: {Number.isFinite(s.values[hover]) ? `${fmt(s.values[hover])} ${unit}` : "no data"}</div>)}
          {band && Number.isFinite(band.low[hover]) && <div>{bandName}: {fmt(band.low[hover])}–{fmt(band.high[hover])} {unit}</div>}
          {markers.filter((m) => m.i === hover).map((m) => <div key={m.label} style={{ color: m.color }}>{m.label}</div>)}
        </div>
      )}
    </div>
  );
}
