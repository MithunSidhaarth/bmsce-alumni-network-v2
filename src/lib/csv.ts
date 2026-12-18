// CSV for spreadsheets, safe against formula injection: a cell that starts
// with = + - @ (or a tab / carriage return) is prefixed with ' so Excel,
// Sheets and Numbers show it as text instead of running it. Same rule as the
// event attendance export.
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows to a CSV document (with a BOM, so Excel reads UTF-8 names correctly). */
export function toCsv(header: string[], rows: unknown[][]): string {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
