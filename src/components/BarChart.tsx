"use client";
import { useState } from "react";

export interface Bar { label: string; value: number; color?: string; note?: string }

/** Horizontal bars on one axis; zero line shown when values go negative. */
export default function BarChart({ bars, unit, fmt = (v) => v.toLocaleString("en", { maximumFractionDigits: 0 }), ariaLabel, rtl = false }:
  { bars: Bar[]; unit: string; fmt?: (v: number) => string; ariaLabel: string; rtl?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const lo = Math.min(0, ...bars.map((b) => b.value));
  const hi = Math.max(0, ...bars.map((b) => b.value));
  const span = hi - lo || 1;
  const pos = (v: number) => (lo < 0 ? 14 : 0) + ((v - lo) / span) * (lo < 0 ? 64 : 76); // room for the value labels
  return (
    <div className="chart" role="img" aria-label={ariaLabel}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(110px, 38%) 1fr", gap: "6px 12px", alignItems: "center", direction: rtl ? "rtl" : "ltr" }}>
        {bars.map((b, i) => {
          const a = pos(Math.min(0, b.value)), w = Math.max(0.4, Math.abs(pos(b.value) - pos(0)));
          return [
            <div key={`l${i}`} style={{ fontSize: "0.85rem", color: "var(--ink-2)", textAlign: "end", lineHeight: 1.3 }}>{b.label}</div>,
            // the number axis always runs left to right, also in Urdu
            <div key={`b${i}`} dir="ltr" style={{ position: "relative", height: 26 }} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <div style={{ position: "absolute", left: `${a}%`, width: `${w}%`, top: 4, bottom: 4, background: b.color ?? "var(--blue)", borderRadius: 4, opacity: hover === null || hover === i ? 1 : 0.55 }} />
              {lo < 0 && <div style={{ position: "absolute", left: `${pos(0)}%`, top: 0, bottom: 0, width: 1, background: "var(--ink-3)" }} />}
              <span className="num" style={{ position: "absolute", left: `calc(${b.value >= 0 ? a + w : a}% ${b.value >= 0 ? "+ 6px" : "- 6px"})`, top: 3, fontSize: "0.82rem", transform: b.value >= 0 ? undefined : "translateX(-100%)", whiteSpace: "nowrap", color: "var(--ink)" }}>
                {fmt(b.value)} {unit}
              </span>
            </div>,
          ];
        })}
      </div>
      {hover !== null && bars[hover].note && <p className="muted" style={{ fontSize: "0.85rem", margin: "8px 0 2px" }}>{bars[hover].note}</p>}
    </div>
  );
}
