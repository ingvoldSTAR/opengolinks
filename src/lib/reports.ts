import { query } from "./db";
import { parseRange, type ReportRange } from "./reportRange";
import { appTimezone } from "./timezone";
import { cleanUtmValue } from "./utm";

/**
 * Account-wide reports: one period, optionally one domain and one campaign, over every link.
 * "Human" clicks are everything that is not a bot or link preview crawler (device = 'bot'), the same rule the rest
 * of the app uses; QR scans are the human clicks that came through a QR code this app generated; bots are shown
 * beside them so the numbers can be checked, never added in.
 */

/** Today as YYYY-MM-DD in the app's time zone (TIMEZONE), where days start and end at midnight. */
export function todayInReportTz(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: appTimezone(), year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export type ReportFilter = { range: ReportRange; domainId: number | null; campaign: string | null };

/** From page or export parameters: range, from, to, d (domain id), c (campaign). Anything unusable is ignored. */
export function parseReportQuery(sp: { range?: string; from?: string; to?: string; d?: string; c?: string }): ReportFilter {
  const d = Number(sp.d);
  return {
    range: parseRange(sp, todayInReportTz()),
    domainId: Number.isInteger(d) && d > 0 ? d : null,
    campaign: cleanUtmValue(sp.c),
  };
}

/** The WHERE conditions and values for a filter, on clicks as c and links as l. */
function scope(f: ReportFilter): { where: string; params: unknown[] } {
  const params: unknown[] = [f.range.from, f.range.to, appTimezone()];
  let where = `c.clicked_at >= (($1::date)::timestamp at time zone $3::text) and c.clicked_at < ((($2::date) + 1)::timestamp at time zone $3::text)`;
  if (f.domainId) {
    params.push(f.domainId);
    where += ` and l.domain_id = $${params.length}`;
  }
  if (f.campaign) {
    params.push(f.campaign);
    where += ` and l.utm_campaign = $${params.length}`;
  }
  return { where, params };
}

const COUNTS = `(count(*) filter (where c.device <> 'bot'))::int as human,
  (count(*) filter (where c.device <> 'bot' and c.via = 'qr'))::int as qr,
  (count(*) filter (where c.device = 'bot'))::int as bots`;

export type Counts = { human: number; qr: number; bots: number };
export type ReportTotals = Counts & { links: number };

export async function reportSummary(f: ReportFilter): Promise<ReportTotals> {
  const { where, params } = scope(f);
  const rows = await query<ReportTotals>(
    `select ${COUNTS}, (count(distinct c.link_id) filter (where c.device <> 'bot'))::int as links
       from clicks c join links l on l.id = c.link_id where ${where}`,
    params,
  );
  return rows[0] ?? { human: 0, qr: 0, bots: 0, links: 0 };
}

/** `day` is the first day of the bucket (a month's first day when the period is grouped by month). */
export type Bucket = { day: string; n: number; qr: number; bots: number };

export async function reportByBucket(f: ReportFilter): Promise<Bucket[]> {
  const { where, params } = scope(f);
  const grain = f.range.grain === "month" ? "month" : "day"; // fixed words, never user text
  return query<Bucket>(
    `select to_char(b.bucket, 'YYYY-MM-DD') as day, coalesce(x.human, 0)::int as n, coalesce(x.qr, 0)::int as qr, coalesce(x.bots, 0)::int as bots
       from generate_series(date_trunc('${grain}', ($1::date)::timestamp), ($2::date)::timestamp, interval '1 ${grain}') as b(bucket)
       left join (
         select date_trunc('${grain}', c.clicked_at at time zone $3::text) as bucket, ${COUNTS}
           from clicks c join links l on l.id = c.link_id
          where ${where}
          group by 1
       ) x on x.bucket = b.bucket
      order by b.bucket`,
    params,
  );
}

export type ReportLink = Counts & {
  id: number;
  host: string;
  slug: string;
  destination_url: string;
  title: string | null;
  campaign: string | null;
  source: string | null;
  medium: string | null;
};

/** Links with traffic in the period, most human clicks first. */
export async function reportTopLinks(f: ReportFilter, limit: number): Promise<ReportLink[]> {
  const { where, params } = scope(f);
  params.push(limit);
  return query<ReportLink>(
    `select l.id, d.host, l.slug, l.destination_url, l.title,
            l.utm_campaign as campaign, l.utm_source as source, l.utm_medium as medium, ${COUNTS}
       from clicks c join links l on l.id = c.link_id join domains d on d.id = l.domain_id
      where ${where}
      group by l.id, d.host
      order by human desc, bots desc, l.id
      limit $${params.length}`,
    params,
  );
}

/** What a report can be broken down by. The SQL is fixed text; the dimension from outside only picks one of these. */
export const DIMENSIONS = {
  referrer: { title: "Referrers", sql: "coalesce(c.referrer, 'Direct or QR')", botsMeaningful: true },
  country: { title: "Countries", sql: "coalesce(c.country, 'Unknown')", botsMeaningful: true },
  // A bot's device is recorded as 'bot', so devices have no bot column and no bot row.
  device: { title: "Devices", sql: "c.device", botsMeaningful: false },
  // Recorded from the moment this was added; earlier clicks have none and read "Not recorded". Bots are left out like devices.
  os: { title: "Operating systems", sql: "coalesce(c.os, 'Not recorded')", botsMeaningful: false },
  browser: { title: "Browsers", sql: "coalesce(c.browser, 'Not recorded')", botsMeaningful: false },
  language: { title: "Languages", sql: "coalesce(c.language, 'Not recorded')", botsMeaningful: false },
  campaign: { title: "Campaign", sql: "coalesce(l.utm_campaign, '(not set)')", botsMeaningful: true },
  source: { title: "Source", sql: "coalesce(l.utm_source, '(not set)')", botsMeaningful: true },
  medium: { title: "Medium", sql: "coalesce(l.utm_medium, '(not set)')", botsMeaningful: true },
  content: { title: "Content", sql: "coalesce(l.utm_content, '(not set)')", botsMeaningful: true },
  term: { title: "Term", sql: "coalesce(l.utm_term, '(not set)')", botsMeaningful: true },
} as const;

export type Dimension = keyof typeof DIMENSIONS;
export const UTM_DIMENSIONS: Dimension[] = ["campaign", "source", "medium", "content", "term"];
/** The breakdowns about the visitor's own device, in the order the Reports page offers them. */
export const VISITOR_DIMENSIONS: Dimension[] = ["device", "os", "browser", "language"];

export function isDimension(value: unknown): value is Dimension {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(DIMENSIONS, value);
}

export type BreakdownRow = Counts & { label: string };

export async function reportBreakdown(f: ReportFilter, dimension: Dimension, limit: number): Promise<BreakdownRow[]> {
  const dim = DIMENSIONS[dimension];
  const { where, params } = scope(f);
  params.push(limit);
  return query<BreakdownRow>(
    `select ${dim.sql} as label, ${COUNTS}
       from clicks c join links l on l.id = c.link_id
      where ${where}${dim.botsMeaningful ? "" : " and c.device <> 'bot'"}
      group by 1
      order by human desc, bots desc, label
      limit $${params.length}`,
    params,
  );
}

/** Bot and preview clicks on one link, for showing beside its counted clicks. */
export async function botClicksForLink(linkId: number): Promise<number> {
  const rows = await query<{ n: number }>(`select count(*)::int as n from clicks where link_id = $1 and device = 'bot'`, [linkId]);
  return rows[0]?.n ?? 0;
}
