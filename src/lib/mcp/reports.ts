import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { lastDays } from "../reportRange";
import {
  UTM_DIMENSIONS,
  parseReportQuery,
  reportBreakdown,
  reportByBucket,
  reportSummary,
  reportTopLinks,
  todayInReportTz,
  type BreakdownRow,
} from "../reports";
import { appTimezone } from "../timezone";
import { shortUrl } from "../url";
import { READS, defineTool, domainByHost, fail, ok, unknownDomain, type Ctx } from "./util";

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

const rows = (list: BreakdownRow[]) => list.map((r) => ({ label: r.label, clicks: r.human, qr_scans: r.qr, bot_clicks: r.bots }));

export function registerReportTools(server: McpServer, _ctx: Ctx): void {
  defineTool(
    server,
    "get_report",
    {
      title: "Report on clicks across all links",
      description:
        "Results across every link for one period: totals, clicks over time, the top links, and breakdowns by referrer, country, device, operating system, browser, language and each campaign-tracking field (campaign, source, medium, content, term). Optionally limited to one domain or one campaign. Use it for questions such as which links or campaigns did best, where traffic came from, or how a month compared. Give `days` for the last N days, or both `from` and `to`; with neither it covers the last 30 days. For one link's own results use get_link.",
      inputSchema: {
        days: z.number().int().min(1).max(731).optional().describe("The last N days, today included."),
        from: DAY.optional().describe("First day, with `to`, instead of `days`."),
        to: DAY.optional().describe("Last day, with `from`."),
        domain: z.string().max(253).optional().describe("Only links on this domain, for example go.example.com."),
        campaign: z.string().max(100).optional().describe("Only links with this exact utm_campaign."),
        top: z.number().int().min(1).max(50).default(10).describe("How many rows in each list."),
      },
      annotations: READS,
    },
    async ({ days, from, to, domain, campaign, top }) => {
      if ((from && !to) || (!from && to)) return fail("Give both from and to, or neither.");
      const span = from && to ? { range: "custom", from, to } : days ? { range: "custom", ...lastDays(days, todayInReportTz()) } : {};
      const filter = parseReportQuery({ ...span, c: campaign });
      if (domain) {
        const d = await domainByHost(domain);
        if (!d) return unknownDomain(domain);
        filter.domainId = d.id;
      }

      const [totals, buckets, links, referrers, countries, devices, systems, browsers, languages, ...utm] = await Promise.all([
        reportSummary(filter),
        reportByBucket(filter),
        reportTopLinks(filter, top),
        reportBreakdown(filter, "referrer", top),
        reportBreakdown(filter, "country", top),
        reportBreakdown(filter, "device", top),
        reportBreakdown(filter, "os", top),
        reportBreakdown(filter, "browser", top),
        reportBreakdown(filter, "language", top),
        ...UTM_DIMENSIONS.map((d) => reportBreakdown(filter, d, top)),
      ]);
      const unit = filter.range.grain === "month" ? "month" : "day";

      return ok({
        period: { from: filter.range.from, to: filter.range.to, days: filter.range.days, grouped_by: unit, time_zone: appTimezone() },
        filters: { domain: domain ?? null, campaign: filter.campaign },
        totals: { clicks: totals.human, qr_scans: totals.qr, bot_clicks: totals.bots, links_with_clicks: totals.links },
        [`clicks_by_${unit}`]: buckets.map((b) => ({ [unit]: unit === "month" ? b.day.slice(0, 7) : b.day, clicks: b.n, qr_scans: b.qr, bot_clicks: b.bots })),
        top_links: links.map((l) => ({
          short_url: shortUrl(l.host, l.slug),
          destination_url: l.destination_url,
          title: l.title,
          campaign: l.campaign,
          clicks: l.human,
          qr_scans: l.qr,
          bot_clicks: l.bots,
        })),
        top_referrers: rows(referrers),
        top_countries: rows(countries),
        top_devices: rows(devices).map(({ label, clicks, qr_scans }) => ({ label, clicks, qr_scans })),
        top_operating_systems: rows(systems).map(({ label, clicks, qr_scans }) => ({ label, clicks, qr_scans })),
        top_browsers: rows(browsers).map(({ label, clicks, qr_scans }) => ({ label, clicks, qr_scans })),
        top_languages: rows(languages).map(({ label, clicks, qr_scans }) => ({ label, clicks, qr_scans })),
        by_campaign_tracking: Object.fromEntries(UTM_DIMENSIONS.map((d, i) => [d, rows(utm[i])])),
        note: `Clicks are visits by people. Bots and link-preview crawlers are counted apart as bot_clicks and never in clicks. qr_scans are the clicks that came through a QR code made by this app (older printed codes carry no marker, so their scans count as ordinary clicks) and are part of clicks. "Direct or QR" means no referrer was sent. Countries read Unknown when the host sends none. Operating system, browser and language are broad names taken from the visitor's browser when the click happened; clicks from before they were recorded read "Not recorded" and cannot be filled in, and bots are left out of them. Days start at midnight ${appTimezone()}; periods over 92 days are grouped by month. There are no unique visitors: the same person opening a link twice counts twice. Each list shows the top ${top} rows by clicks.`,
      });
    },
  );
}
