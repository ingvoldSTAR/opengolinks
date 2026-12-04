import { NextResponse, type NextRequest } from "next/server";
import { carryPath } from "./carryPath";
import type { Domain } from "./links";

/**
 * For a domain that has moved and is set to keep the path: a permanent redirect to the same path on the new site, or null
 * when the domain is not set up that way. Callers try real links and galleries first, so those always win.
 * Permanent, because the old addresses (an old blog's posts, say) have moved for good and search engines should follow.
 */
export function carriedRedirect(req: NextRequest, host: string, domain: Domain | null): NextResponse | null {
  if (!domain?.keep_path || !domain.not_found_url) return null;
  const to = carryPath(domain.not_found_url, req.nextUrl.pathname, req.nextUrl.search);
  // A target on this very domain would send the visitor round in circles.
  if (!to || new URL(to).host === host) return null;
  return NextResponse.redirect(to, { status: 301, headers: { "Cache-Control": "public, max-age=3600" } });
}
