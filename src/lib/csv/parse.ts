// Small CSV reader for uploaded meter files. Runs in the browser; nothing is sent anywhere.
export const MAX_BYTES = 50 * 1024 * 1024;
export const MAX_ROWS = 2_000_000;

export class InputError extends Error {}

export function splitCsv(text: string): string[][] {
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/).filter((l) => l.trim() !== "");
  if (lines.length > MAX_ROWS) throw new InputError(`The file has more than ${MAX_ROWS.toLocaleString("en")} rows.`);
  if (lines.length === 0) throw new InputError("The file is empty.");
  const first = lines[0];
  const sep = [";", "\t", ","].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
}

/** A number, accepting a decimal comma ("1,5") when the separator is not a comma. */
export function num(s: string | undefined): number {
  if (s === undefined) return NaN;
  const t = s.trim();
  if (t === "" || /^(na|nan|null|-)$/i.test(t)) return NaN;
  const v = Number(/^-?\d+,\d+$/.test(t) ? t.replace(",", ".") : t);
  return Number.isFinite(v) ? v : NaN;
}

/** Wall-clock time as milliseconds (treated as UTC so there are no time-zone shifts).
 *  Accepts 2017-03-26 02:00[:00], 2017-03-26T02:00, 26.03.2017 02:00, 26/03/2017 02:00 and dates alone. */
export function parseTime(s: string, dayFirst = true): number {
  const t = s.trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  let y: number, mo: number, d: number, h = 0, mi = 0;
  if (m) {
    [y, mo, d] = [+m[1], +m[2], +m[3]];
    h = m[4] ? +m[4] : 0;
    mi = m[5] ? +m[5] : 0;
  } else {
    m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return NaN;
    [d, mo] = dayFirst ? [+m[1], +m[2]] : [+m[2], +m[1]];
    y = +m[3];
    h = m[4] ? +m[4] : 0;
    mi = m[5] ? +m[5] : 0;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59) return NaN;
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  return new Date(ms).getUTCDate() === d || h === 24 ? ms : NaN;
}

/** Decide day-first vs month-first for slash dates from the data itself. */
export function guessDayFirst(cells: string[]): boolean {
  for (const c of cells) {
    const m = c.trim().match(/^(\d{1,2})\/(\d{1,2})\/\d{4}/);
    if (m && +m[2] > 12) return false;
  }
  return true;
}

export interface Table {
  header: string[];
  rows: string[][];
  timeCol: number;
  numericCols: number[];
}

/** Find the time column and the numeric columns. */
export function readTable(text: string): Table {
  if (text.length > MAX_BYTES) throw new InputError("The file is larger than 50 MB.");
  const all = splitCsv(text);
  const hasHeader = all[0].some((c) => c !== "" && Number.isNaN(num(c)) && Number.isNaN(parseTime(c)));
  const header = hasHeader ? all[0] : all[0].map((_, i) => `column ${i + 1}`);
  const rows = hasHeader ? all.slice(1) : all;
  if (rows.length < 2) throw new InputError("The file needs at least two rows of readings.");
  const sample = rows.slice(0, 200);
  const width = header.length;
  let timeCol = -1;
  for (let c = 0; c < width; c++) {
    const ok = sample.filter((r) => !Number.isNaN(parseTime(r[c] ?? ""))).length;
    if (ok >= sample.length * 0.9) { timeCol = c; break; }
  }
  if (timeCol < 0) throw new InputError("No date or time column found. Use dates like 2024-01-31 or 31.01.2024 13:00.");
  const numericCols: number[] = [];
  for (let c = 0; c < width; c++) {
    if (c === timeCol) continue;
    const ok = sample.filter((r) => !Number.isNaN(num(r[c]))).length;
    if (ok >= sample.length * 0.5) numericCols.push(c);
  }
  if (numericCols.length === 0) throw new InputError("No column of numbers found next to the dates.");
  return { header, rows, timeCol, numericCols };
}

/** "minute", "15 minutes", "hour" for a step in milliseconds. */
export function every(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m === 1) return "minute";
  if (m === 60) return "hour";
  return m % 60 === 0 ? `${m / 60} hours` : `${m} minutes`;
}
