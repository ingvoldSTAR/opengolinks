import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/auth";
import { toCsv } from "@/lib/csvExport";
import { DIMENSIONS, isDimension, parseReportQuery, reportBreakdown, reportByBucket, reportTopLinks } from "@/lib/reports";

export const dynamic = "force-dynamic";

/** The most rows one file holds: far more than any report here has, but a bound all the same. */
const MAX_ROWS = 50_000;

export async function GET(req: NextRequest) {
  // Any signed-in person, like the Reports page itself.
  if (!(await isAdmin())) return new NextResponse("Unauthorised", { status: 401 });

  const q = req.nextUrl.searchParams;
  const filter = parseReportQuery({
    range: q.get("range") ?? undefined,
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
    d: q.get("d") ?? undefined,
    c: q.get("c") ?? undefined,
  });
  const kind = q.get("kind") ?? "";
  const period = `${filter.range.from}_to_${filter.range.to}`;

  let name: string;
  let body: string;
  if (kind === "links") {
    const rows = await reportTopLinks(filter, MAX_ROWS);
    name = `links-${period}`;
    body = toCsv(
      ["Short link", "Destination", "Title", "Campaign", "Source", "Medium", "Clicks", "QR scans", "Bot clicks"],
      rows.map((l) => [`${l.host}/${l.slug}`, l.destination_url, l.title, l.campaign, l.source, l.medium, l.human, l.qr, l.bots]),
    );
  } else if (kind === "days") {
    const rows = await reportByBucket(filter);
    const month = filter.range.grain === "month";
    name = `${month ? "months" : "days"}-${period}`;
    body = toCsv([month ? "Month" : "Day", "Clicks", "QR scans", "Bot clicks"], rows.map((b) => [month ? b.day.slice(0, 7) : b.day, b.n, b.qr, b.bots]));
  } else if (isDimension(kind)) {
    const dim = DIMENSIONS[kind];
    const rows = await reportBreakdown(filter, kind, MAX_ROWS);
    name = `${kind}-${period}`;
    body = toCsv(
      dim.botsMeaningful ? [dim.title, "Clicks", "QR scans", "Bot clicks"] : [dim.title, "Clicks", "QR scans"],
      rows.map((r) => (dim.botsMeaningful ? [r.label, r.human, r.qr, r.bots] : [r.label, r.human, r.qr])),
    );
  } else {
    return new NextResponse("Unknown export. Use kind=links, days, or one of: " + Object.keys(DIMENSIONS).join(", "), { status: 400 });
  }

  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
