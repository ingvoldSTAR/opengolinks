// Writing CSV for spreadsheets (csv.ts reads it, for imports). No imports on purpose, so it is easy to test.

type Cell = string | number | null | undefined;

/**
 * One CSV field. Text that starts with = + - @ (or a tab or return) would be run as a formula by Excel and Google Sheets,
 * and slugs, titles and referrers come from outside, so a ' goes in front to make it plain text. Numbers are left alone.
 */
export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  let text = typeof value === "number" ? String(value) : value;
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole file: a header row and the rows, with a byte order mark so Excel reads accents and symbols as UTF-8. */
export function toCsv(header: string[], rows: Cell[][]): string {
  return "﻿" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
