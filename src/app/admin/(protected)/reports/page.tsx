import Link from "next/link";
import { DailyBars } from "@/components/DailyBars";
import { inputClass, labelClass } from "@/components/styles";
import { listCampaigns, listDomains } from "@/lib/links";
import { PRESETS } from "@/lib/reportRange";
import { appTimezone } from "@/lib/timezone";
import {
  DIMENSIONS,
  UTM_DIMENSIONS,
  VISITOR_DIMENSIONS,
  isDimension,
  parseReportQuery,
  reportBreakdown,
  reportByBucket,
  reportSummary,
  reportTopLinks,
  type BreakdownRow,
  type Dimension,
} from "@/lib/reports";

export const dynamic = "force-dynamic";

const card = "card p-5";
const TOP = 10;
const nf = new Intl.NumberFormat("en-GB");

type Params = { range?: string; from?: string; to?: string; d?: string; c?: string; utm?: string; v?: string };

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function dayLabel(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const languageNames = new Intl.DisplayNames("en", { type: "language", fallback: "code" });
/** "en" reads as English; anything that is not a language code ("Unknown", "Not recorded") is left as it is. */
function languageLabel(code: string): string {
  if (!/^[a-z]{2,3}$/.test(code)) return code;
  try {
    const name = languageNames.of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

function Tile({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className={card}>
      <div className="text-xs font-bold uppercase tracking-wider text-mute">{label}</div>
      <div className="mt-1 text-3xl font-extrabold tabular-nums">{nf.format(value)}</div>
      {note && <div className="mt-1 text-xs text-mute">{note}</div>}
    </div>
  );
}

/** Clicks per label with its share of all counted clicks, and the bots seen under the same label. */
function Breakdown({
  title,
  rows,
  total,
  showBots,
  tabs,
  note,
  labelOf,
}: {
  title: string;
  rows: BreakdownRow[];
  total: number;
  showBots: boolean;
  tabs?: React.ReactNode;
  note?: string;
  labelOf?: (label: string) => string;
}) {
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold">{title}</h2>
        {tabs}
      </div>
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-mute">
          <tr>
            <th className="pb-2 font-bold">&nbsp;</th>
            <th className="pb-2 text-right font-bold">Clicks</th>
            <th className="pb-2 text-right font-bold">Share</th>
            {showBots && <th className="pb-2 text-right font-bold">Bots</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-line">
              <td className="max-w-[16rem] truncate py-2 pr-3" title={r.label}>{labelOf ? labelOf(r.label) : r.label}</td>
              <td className="py-2 text-right font-semibold tabular-nums">{nf.format(r.human)}</td>
              <td className="py-2 text-right tabular-nums text-mute">{total > 0 ? `${Math.round((r.human / total) * 100)}%` : ""}</td>
              {showBots && <td className="py-2 text-right tabular-nums text-mute">{nf.format(r.bots)}</td>}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr className="border-t border-line">
              <td colSpan={showBots ? 4 : 3} className="py-3 text-mute">No data in this period.</td>
            </tr>
          )}
        </tbody>
      </table>
      {note && <p className="mt-3 text-xs text-mute">{note}</p>}
    </section>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const sp: Params = { range: first(raw.range), from: first(raw.from), to: first(raw.to), d: first(raw.d), c: first(raw.c), utm: first(raw.utm), v: first(raw.v) };
  const filter = parseReportQuery(sp);
  const utm: Dimension = isDimension(sp.utm) && UTM_DIMENSIONS.includes(sp.utm) ? sp.utm : "campaign";

  const visitor: Dimension = isDimension(sp.v) && VISITOR_DIMENSIONS.includes(sp.v) ? sp.v : "device";

  const [domains, campaigns, totals, buckets, topLinks, referrers, countries, visitorRows, utmRows] = await Promise.all([
    listDomains(),
    listCampaigns(),
    reportSummary(filter),
    reportByBucket(filter),
    reportTopLinks(filter, TOP),
    reportBreakdown(filter, "referrer", TOP),
    reportBreakdown(filter, "country", TOP),
    reportBreakdown(filter, visitor, TOP),
    reportBreakdown(filter, utm, TOP),
  ]);

  // The page's own settings, carried into the tabs and the CSV links so they describe what is on screen.
  const carried = new URLSearchParams();
  if (filter.range.preset) carried.set("range", filter.range.preset);
  else {
    carried.set("range", "custom");
    carried.set("from", filter.range.from);
    carried.set("to", filter.range.to);
  }
  if (filter.domainId) carried.set("d", String(filter.domainId));
  if (filter.campaign) carried.set("c", filter.campaign);
  // Each tab keeps the other's choice when it is clicked.
  if (utm !== "campaign") carried.set("utm", utm);
  if (visitor !== "device") carried.set("v", visitor);
  const withParams = (extra: Record<string, string>) => {
    const p = new URLSearchParams(carried);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return p.toString();
  };

  const grainWord = filter.range.grain === "month" ? "month" : "day";
  const bucketsAsDayCounts = buckets.map((b) => ({ day: b.day, n: b.n }));
  const csv = (kind: string, label: string) => (
    <li key={kind}>
      <a href={`/api/reports/export?${withParams({ kind })}`} className="text-accent-deep hover:underline">{label}</a>
    </li>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight">Reports</h1>
        <p className="mt-1 text-sm text-mute">
          Every link across your domains for one period. Bots and link previews are shown apart and never counted as clicks.
        </p>
      </div>

      <form method="get" action="/admin/reports" className={`${card} grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto]`}>
        <div>
          <label htmlFor="r-range" className={labelClass}>Period</label>
          <select id="r-range" name="range" defaultValue={filter.range.preset ?? "custom"} className={inputClass}>
            {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            <option value="custom">Custom range</option>
          </select>
        </div>
        <div>
          <label htmlFor="r-from" className={labelClass}>From</label>
          <input id="r-from" type="date" name="from" defaultValue={filter.range.from} className={inputClass} />
        </div>
        <div>
          <label htmlFor="r-to" className={labelClass}>To</label>
          <input id="r-to" type="date" name="to" defaultValue={filter.range.to} className={inputClass} />
        </div>
        <div>
          <label htmlFor="r-d" className={labelClass}>Domain</label>
          <select id="r-d" name="d" defaultValue={filter.domainId ? String(filter.domainId) : ""} className={inputClass}>
            <option value="">All domains</option>
            {domains.map((d) => <option key={d.id} value={d.id}>{d.host}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="r-c" className={labelClass}>Campaign</label>
          <select id="r-c" name="c" defaultValue={filter.campaign ?? ""} className={inputClass}>
            <option value="">All campaigns</option>
            {campaigns.map((c) => <option key={c.campaign} value={c.campaign}>{c.campaign}</option>)}
          </select>
        </div>
        <button type="submit" className="rounded-lg border border-transparent bg-accent px-5 py-2.5 text-sm font-extrabold italic text-white transition-colors hover:bg-accent-deep">
          Update
        </button>
        <p className="text-xs text-mute sm:col-span-2 lg:col-span-6">
          The two dates are used when the period is a custom range. {dayLabel(filter.range.from)} to {dayLabel(filter.range.to)} ({filter.range.days}{" "}
          {filter.range.days === 1 ? "day" : "days"}), days following {appTimezone()} time.
        </p>
      </form>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Tile label="Clicks" value={totals.human} note="People, not bots" />
        <Tile label="QR scans" value={totals.qr} note="Part of the clicks" />
        <Tile label="Links with clicks" value={totals.links} />
        <Tile label="Bot clicks" value={totals.bots} note="Not counted anywhere else" />
      </div>

      <section className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold">Clicks per {grainWord}</h2>
          <details className="relative text-sm">
            <summary className="cursor-pointer font-semibold text-accent-deep">Download CSV</summary>
            <ul className="absolute right-0 z-10 mt-2 w-52 space-y-1.5 rounded-lg border border-line bg-white p-3 shadow-lg">
              {csv("links", "Links")}
              {csv("days", filter.range.grain === "month" ? "Months" : "Days")}
              {csv("referrer", "Referrers")}
              {csv("country", "Countries")}
              {VISITOR_DIMENSIONS.map((d) => csv(d, DIMENSIONS[d].title))}
              {UTM_DIMENSIONS.map((d) => csv(d, `UTM ${DIMENSIONS[d].title.toLowerCase()}`))}
            </ul>
          </details>
        </div>
        <div className="mt-4"><DailyBars data={bucketsAsDayCounts} grain={filter.range.grain} table={false} /></div>
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer text-mute">View as table</summary>
          <table className="mt-2 w-full max-w-md text-left">
            <thead>
              <tr className="text-mute">
                <th className="py-1 font-medium">{filter.range.grain === "month" ? "Month" : "Day"}</th>
                <th className="py-1 text-right font-medium">Clicks</th>
                <th className="py-1 text-right font-medium">QR scans</th>
                <th className="py-1 text-right font-medium">Bots</th>
              </tr>
            </thead>
            <tbody>
              {buckets.filter((b) => b.n + b.bots > 0).map((b) => (
                <tr key={b.day}>
                  <td className="py-0.5">{filter.range.grain === "month" ? b.day.slice(0, 7) : b.day}</td>
                  <td className="py-0.5 text-right tabular-nums">{b.n}</td>
                  <td className="py-0.5 text-right tabular-nums">{b.qr}</td>
                  <td className="py-0.5 text-right tabular-nums">{b.bots}</td>
                </tr>
              ))}
              {totals.human + totals.bots === 0 && <tr><td colSpan={4} className="py-1 text-mute">No clicks in this period.</td></tr>}
            </tbody>
          </table>
        </details>
      </section>

      <section className="overflow-hidden card">
        <div className="flex items-baseline justify-between px-5 pt-5">
          <h2 className="text-lg font-extrabold">Top links</h2>
          <a href={`/api/reports/export?${withParams({ kind: "links" })}`} className="text-sm font-semibold text-accent-deep hover:underline">All links as CSV</a>
        </div>
        <table className="mt-3 w-full text-left text-sm">
          <thead className="border-y border-line text-xs uppercase tracking-wider text-mute">
            <tr>
              <th className="px-5 py-3 font-bold">Short link</th>
              <th className="px-5 py-3 text-right font-bold">Clicks</th>
              <th className="px-5 py-3 text-right font-bold">QR scans</th>
              <th className="px-5 py-3 text-right font-bold">Bots</th>
            </tr>
          </thead>
          <tbody>
            {topLinks.map((l) => (
              <tr key={l.id} className="border-b border-line last:border-0">
                <td className="max-w-0 px-5 py-3">
                  <Link href={`/admin/links/${l.id}`} className="font-extrabold hover:text-accent-deep hover:underline">{l.host}/{l.slug}</Link>
                  <div className="truncate text-xs text-mute" title={l.destination_url}>{l.title ? `${l.title} · ` : ""}{l.destination_url}</div>
                </td>
                <td className="px-5 py-3 text-right text-base font-semibold tabular-nums">{nf.format(l.human)}</td>
                <td className="px-5 py-3 text-right tabular-nums">{nf.format(l.qr)}</td>
                <td className="px-5 py-3 text-right tabular-nums text-mute">{nf.format(l.bots)}</td>
              </tr>
            ))}
            {topLinks.length === 0 && (
              <tr><td colSpan={4} className="px-5 py-6 text-center text-mute">No clicks in this period.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Breakdown title="Referrers" rows={referrers} total={totals.human} showBots />
        <Breakdown title="Countries" rows={countries} total={totals.human} showBots />
        <Breakdown
          title="Visitors"
          rows={visitorRows}
          total={totals.human}
          showBots={false}
          labelOf={visitor === "language" ? languageLabel : undefined}
          note={visitor === "device" ? undefined : "Recorded from the day this was added. Earlier clicks read Not recorded and cannot be filled in."}
          tabs={
            <nav aria-label="Visitor detail" className="flex flex-wrap gap-1 text-xs">
              {VISITOR_DIMENSIONS.map((d) => (
                <Link
                  key={d}
                  href={`/admin/reports?${withParams({ v: d })}`}
                  aria-current={d === visitor ? "true" : undefined}
                  className={`rounded-md px-2 py-1 font-semibold ${d === visitor ? "bg-ink text-white" : "text-ink/70 hover:bg-ink/5"}`}
                >
                  {{ device: "Device", os: "System", browser: "Browser", language: "Language" }[d as "device" | "os" | "browser" | "language"]}
                </Link>
              ))}
            </nav>
          }
        />
        <Breakdown
          title="Campaign tracking"
          rows={utmRows}
          total={totals.human}
          showBots
          tabs={
            <nav aria-label="Campaign tracking field" className="flex flex-wrap gap-1 text-xs">
              {UTM_DIMENSIONS.map((d) => (
                <Link
                  key={d}
                  href={`/admin/reports?${withParams({ utm: d })}`}
                  aria-current={d === utm ? "true" : undefined}
                  className={`rounded-md px-2 py-1 font-semibold ${d === utm ? "bg-ink text-white" : "text-ink/70 hover:bg-ink/5"}`}
                >
                  {DIMENSIONS[d].title}
                </Link>
              ))}
            </nav>
          }
        />
      </div>

      <details className={card}>
        <summary className="cursor-pointer text-sm font-extrabold">How clicks are counted</summary>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-ink/80">
          <li>A click is one visit to a short link. The same person opening it twice counts twice: the app does not identify visitors.</li>
          <li>
            Visits by bots and link-preview crawlers (Slack, WhatsApp, LinkedIn, Facebook and similar, recognised by their user agent) are recorded as bots.
            They have their own column and are left out of every other number.
          </li>
          <li>
            QR scans are the clicks that came through a QR code downloaded from this app, which carries a marker. Codes printed before that was added have none,
            so their scans count as ordinary clicks.
          </li>
          <li>Direct or QR means no referrer was sent: a typed address, most apps, and QR scans.</li>
          <li>Countries come from the host&apos;s network and read Unknown when it does not send one.</li>
          <li>Days start at midnight in {appTimezone()} (the TIMEZONE setting). Periods over 92 days are grouped by month.</li>
          <li>
            These numbers will not match Google Analytics. It counts visits to the destination page that loaded its script, so blockers, slow loads and visits that
            never finished loading are missing there, while this counts every redirect.
          </li>
        </ul>
      </details>
    </div>
  );
}
