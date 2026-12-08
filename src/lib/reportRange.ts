// The period a report covers. No imports on purpose: this is plain date arithmetic on YYYY-MM-DD days, easy to test,
// and shared by the Reports page, its CSV export and the MCP report tool.

export type ReportGrain = "day" | "month";
export type ReportRange = {
  /** The preset chosen ("30d"), or null for a custom range. */
  preset: string | null;
  /** First and last day included, as YYYY-MM-DD in the report's time zone. */
  from: string;
  to: string;
  days: number;
  /** Long periods are grouped by month so the chart stays readable. */
  grain: ReportGrain;
};

export const PRESETS = [
  { key: "7d", days: 7, label: "Last 7 days" },
  { key: "30d", days: 30, label: "Last 30 days" },
  { key: "90d", days: 90, label: "Last 90 days" },
  { key: "12m", days: 365, label: "Last 12 months" },
] as const;

export const DEFAULT_PRESET = "30d";
/** The longest period one report covers. */
export const MAX_DAYS = 731;
const MONTHLY_FROM_DAYS = 92;
const DAY_MS = 86_400_000;
const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

/** Midnight UTC of a real calendar day, or null when the text is not one (2026-02-31 is not). */
function dayToMs(day: string | null | undefined): number | null {
  if (!day || !DAY_FORMAT.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day ? null : ms;
}

const msToDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Turns what the page or tool was given into a period. A preset ("7d", "30d", "90d", "12m") counts back from `today`.
 * A custom range needs both days; it is cut off at today, swapped if the wrong way round, and held to MAX_DAYS.
 * Anything unusable gives the default (last 30 days) rather than an error.
 */
export function parseRange(input: { range?: string | null; from?: string | null; to?: string | null }, today: string): ReportRange {
  const todayMs = dayToMs(today);
  if (todayMs === null) throw new Error(`today is not a day: ${today}`);

  const fromMs = dayToMs(input.from);
  const toMs = dayToMs(input.to);
  const wantsCustom = input.range === "custom" || (!input.range && (fromMs !== null || toMs !== null));

  if (wantsCustom && fromMs !== null && toMs !== null) {
    // The right way round first, then no later than today (a period that starts after today becomes today alone).
    const end = Math.min(Math.max(fromMs, toMs), todayMs);
    let start = Math.min(Math.min(fromMs, toMs), end);
    if ((end - start) / DAY_MS + 1 > MAX_DAYS) start = end - (MAX_DAYS - 1) * DAY_MS;
    return build(null, start, end);
  }

  const preset = PRESETS.find((p) => p.key === input.range) ?? PRESETS.find((p) => p.key === DEFAULT_PRESET)!;
  return build(preset.key, todayMs - (preset.days - 1) * DAY_MS, todayMs);
}

function build(preset: string | null, start: number, end: number): ReportRange {
  const days = Math.round((end - start) / DAY_MS) + 1;
  return { preset, from: msToDay(start), to: msToDay(end), days, grain: days > MONTHLY_FROM_DAYS ? "month" : "day" };
}

/** The last `days` days up to and including `today`, as the from/to pair parseRange takes as a custom range. */
export function lastDays(days: number, today: string): { from: string; to: string } {
  const todayMs = dayToMs(today);
  if (todayMs === null) throw new Error(`today is not a day: ${today}`);
  return { from: msToDay(todayMs - (Math.max(1, Math.floor(days)) - 1) * DAY_MS), to: today };
}
