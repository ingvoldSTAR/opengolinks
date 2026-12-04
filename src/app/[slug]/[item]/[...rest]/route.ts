import { NextResponse, type NextRequest } from "next/server";
import { carriedRedirect } from "@/lib/forward";
import { hostFromHeaders } from "@/lib/host";
import { findDomain } from "@/lib/links";

/** Three or more path parts (/2020/05/old-post). Nothing here is a short link; only a domain that has moved does anything with it. */
export async function GET(req: NextRequest) {
  const host = hostFromHeaders(req.headers);
  return carriedRedirect(req, host, await findDomain(host)) ?? new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}
