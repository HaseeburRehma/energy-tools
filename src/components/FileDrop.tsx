"use client";
import { useRef, useState } from "react";
import { MAX_BYTES } from "@/lib/csv/parse";

/** Opens a local file. The file is read in the browser; nothing is uploaded. */
export default function FileDrop({ onText, hint }: { onText: (text: string, name: string) => void; hint: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState("");
  async function take(f: File | undefined) {
    if (!f) return;
    setErr("");
    if (f.size > MAX_BYTES) { setErr("This file is larger than 50 MB. Split it into smaller files."); return; }
    try { onText(await f.text(), f.name); } catch { setErr("The file could not be read."); }
  }
  return (
    <div
      className={`drop${over ? " over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
    >
      <p style={{ margin: "0 0 10px" }}>Drop a CSV file here, or</p>
      <button type="button" className="primary" onClick={() => input.current?.click()}>Choose a file</button>
      <input ref={input} type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      <p className="muted" style={{ margin: "10px 0 0", fontSize: "0.88rem" }}>{hint}</p>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
