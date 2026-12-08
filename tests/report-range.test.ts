import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRange } from "../src/lib/reportRange.ts";
import { csvCell, toCsv } from "../src/lib/csvExport.ts";

const today = "2026-12-08";

test("presets count back from today, today included", () => {
  assert.deepEqual(parseRange({ range: "7d" }, today), { preset: "7d", from: "2026-12-02", to: "2026-12-08", days: 7, grain: "day" });
  assert.equal(parseRange({ range: "30d" }, today).from, "2026-11-09");
});

test("nothing, or nonsense, gives the last 30 days", () => {
  for (const input of [{}, { range: "forever" }, { range: "custom" }, { range: "custom", from: "2026-12-01" }, { from: "garbage", to: "2026-13-45" }]) {
    const r = parseRange(input, today);
    assert.equal(r.preset, "30d");
    assert.equal(r.days, 30);
    assert.equal(r.to, today);
  }
});

test("long periods are grouped by month, 92 days and under by day", () => {
  assert.equal(parseRange({ range: "90d" }, today).grain, "day");
  assert.equal(parseRange({ range: "12m" }, today).grain, "month");
  assert.equal(parseRange({ range: "custom", from: "2026-09-08", to: "2026-12-08" }, today).days, 92);
  assert.equal(parseRange({ range: "custom", from: "2026-09-08", to: "2026-12-08" }, today).grain, "day");
  assert.equal(parseRange({ range: "custom", from: "2026-09-07", to: "2026-12-08" }, today).grain, "month");
});

test("a custom range is used as given, and picked when from and to arrive without a preset", () => {
  const r = parseRange({ range: "custom", from: "2026-11-01", to: "2026-11-30" }, today);
  assert.deepEqual(r, { preset: null, from: "2026-11-01", to: "2026-11-30", days: 30, grain: "day" });
  assert.equal(parseRange({ from: "2026-11-01", to: "2026-11-30" }, today).preset, null);
});

test("a custom range is cut off at today, swapped when backwards, and limited to two years", () => {
  assert.equal(parseRange({ range: "custom", from: "2026-12-01", to: "2027-03-01" }, today).to, today);
  const swapped = parseRange({ range: "custom", from: "2026-11-30", to: "2026-11-01" }, today);
  assert.equal(swapped.from, "2026-11-01");
  assert.equal(swapped.to, "2026-11-30");
  const long = parseRange({ range: "custom", from: "2015-01-01", to: "2026-12-08" }, today);
  assert.equal(long.days, 731);
  assert.equal(long.to, today);
});

test("impossible dates are not accepted", () => {
  assert.equal(parseRange({ range: "custom", from: "2026-02-31", to: "2026-03-05" }, today).preset, "30d");
});

test("CSV fields are quoted when they need it", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(csvCell("two\nlines"), '"two\nlines"');
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(0), "0");
});

test("CSV text that a spreadsheet would run as a formula is made plain, numbers are left alone", () => {
  assert.equal(csvCell("=HYPERLINK(\"http://evil\")"), `"'=HYPERLINK(""http://evil"")"`);
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("-2"), "'-2");
  assert.equal(csvCell("@sum"), "'@sum");
  assert.equal(csvCell(-5), "-5");
});

test("a CSV file has a byte order mark, a header and CRLF lines", () => {
  assert.equal(toCsv(["a", "b"], [["x", 1], ["y,z", 2]]), '﻿a,b\r\nx,1\r\n"y,z",2\r\n');
});

test("lastDays gives the last N days, today included", async () => {
  const { lastDays } = await import("../src/lib/reportRange.ts");
  assert.deepEqual(lastDays(1, today), { from: today, to: today });
  assert.deepEqual(lastDays(7, today), { from: "2026-12-02", to: today });
  assert.equal(parseRange({ range: "custom", ...lastDays(45, today) }, today).days, 45);
});
