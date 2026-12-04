import { NextResponse, type NextRequest } from "next/server";
import { unknownPathRedirect } from "@/lib/forward";
import { hostFromHeaders } from "@/lib/host";
import { findDomain } from "@/lib/links";

/** Three or more path parts (/2020/05/old-post). Nothing here is a short link; the domain's "does not exist" address (carried, if it keeps the path) is all that applies. */
export async function GET(req: NextRequest) {
  const host = hostFromHeaders(req.headers);
  return unknownPathRedirect(req, host, await findDomain(host)) ?? new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}
