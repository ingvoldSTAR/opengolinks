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
  const to = carryPath(domain.not_found_url, req.nextUrl.pathname, req.nextUrl.search, { lastPartOnly: domain.keep_slug_only });
  // A target on this very domain would send the visitor round in circles.
  if (!to || new URL(to).host === host) return null;
  return NextResponse.redirect(to, { status: 301, headers: { "Cache-Control": "public, max-age=3600" } });
}

/**
 * What an address with two or more parts gets when it is not a gallery button: the carried redirect if the domain keeps the
 * path, else the domain's "does not exist" address like any other unknown address, else null (the caller answers 404).
 */
export function unknownPathRedirect(req: NextRequest, host: string, domain: Domain | null): NextResponse | null {
  const carried = carriedRedirect(req, host, domain);
  if (carried) return carried;
  return domain?.not_found_url ? NextResponse.redirect(domain.not_found_url, 302) : null;
}
