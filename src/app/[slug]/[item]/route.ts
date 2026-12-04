import { after, NextResponse, type NextRequest } from "next/server";
import { findClickableItem, findGallery, recordGalleryEvent } from "@/lib/galleries";
import { safeHttpUrl } from "@/lib/gallery-render";
import { unknownPathRedirect } from "@/lib/forward";
import { hostFromHeaders } from "@/lib/host";
import { countryFromHeaders, findDomain } from "@/lib/links";

/** /<gallery slug>/<item id>: counts a click on a gallery button, then sends the visitor on. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ slug: string; item: string }> }) {
  const { slug, item } = await ctx.params;
  const host = hostFromHeaders(req.headers);
  // Not a gallery button: on a domain that has moved, this is an old address to carry over (blog.old.example/2020/post).
  const notFound = async () =>
    unknownPathRedirect(req, host, await findDomain(host)) ?? new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

  const itemId = /^\d{1,9}$/.test(item) ? Number(item) : null;
  if (itemId === null) return notFound();

  const gallery = await findGallery(host, slug.toLowerCase());
  if (!gallery?.published) return notFound();

  const target = await findClickableItem(gallery.id, itemId);
  const destination = safeHttpUrl(target?.url);
  if (!target || !destination) return notFound();

  after(() =>
    recordGalleryEvent(gallery.id, target.id, {
      referrer: req.headers.get("referer"),
      country: countryFromHeaders(req.headers),
      userAgent: req.headers.get("user-agent"),
      via: null,
    }).catch((err) => console.error("gallery click not recorded", err)),
  );

  return NextResponse.redirect(destination, { status: 302, headers: { "Cache-Control": "no-store" } });
}
