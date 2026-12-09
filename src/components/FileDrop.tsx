"use client";
import { useRef, useState } from "react";
import { MAX_BYTES } from "@/lib/csv/parse";
import { FileIcon } from "./Icons";

/** Opens a local file. The file is read in the browser; nothing is uploaded. */
export default function FileDrop({ onText, hint, disabled = false }: { onText: (text: string, name: string) => void; hint: string; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState("");
  async function take(f: File | undefined) {
    if (!f || disabled) return;
    setErr("");
    if (f.size === 0) { setErr("This file is empty."); return; }
    if (f.size > MAX_BYTES) { setErr("This file is larger than 50 MB. Split it into smaller files, for example one per year."); return; }
    if (/\.(xlsx?|ods|numbers|pdf|zip)$/i.test(f.name)) { setErr("This looks like a spreadsheet or archive. Save it as CSV first (File → Save as → CSV), then open the CSV here."); return; }
    try { onText(await f.text(), f.name); } catch { setErr("The file could not be read. Check that it is a text or CSV file."); }
  }
  return (
    <div
      className={`drop${over ? " over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}
    >
      <span className="drop-icon"><FileIcon /></span>
      <p className="drop-title">Open your CSV file</p>
      <button type="button" className="primary" disabled={disabled} onClick={() => input.current?.click()}>Choose a file</button>
      <p className="drop-hint"><span className="drag">or drag it here. </span>{hint}</p>
      <input ref={input} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />
      {err && <p className="error" role="alert" style={{ margin: "4px 0 0", textAlign: "start" }}>{err}</p>}
    </div>
  );
}
