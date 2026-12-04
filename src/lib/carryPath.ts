// "Keep the path": an old domain that has moved sends every address on to the same address on the new site.
// No imports on purpose, so this stays easy to test.

/**
 * Where blog.old.example/some-post should go when the domain forwards to `target`: the same path (and query) on the
 * target's own site. A path in the target is kept as a prefix, so https://example.com/blog gives
 * https://example.com/blog/some-post. Returns null when the target is not a usable web address.
 * With `lastPartOnly`, only the last part of the path (the slug) is carried: /2015/12/some-post gives /blog/some-post.
 * The visitor's path is added after the target's origin, so it can never change which site the visitor is sent to.
 */
export function carryPath(target: string, pathname: string, search: string, opts: { lastPartOnly?: boolean } = {}): string | null {
  let base: URL;
  try {
    base = new URL(target);
  } catch {
    return null;
  }
  if (base.protocol !== "http:" && base.protocol !== "https:") return null;

  const prefix = base.pathname.replace(/\/+$/, "");
  // Old blogs often put a date in front of the slug (/2015/12/some-post); the new site has just the slug, so the last part is all that carries.
  const parts = pathname.split("/").filter(Boolean);
  const path = opts.lastPartOnly ? `/${parts[parts.length - 1] ?? ""}` : pathname.startsWith("/") ? pathname : `/${pathname}`;
  let url: URL;
  try {
    url = new URL(`${base.origin}${prefix}${path}`);
  } catch {
    return null;
  }
  if (url.origin !== base.origin) return null;

  // Anything already in the target's query stays; the visitor's own values win when both name the same one.
  for (const [k, v] of base.searchParams) url.searchParams.set(k, v);
  for (const [k, v] of new URLSearchParams(search)) url.searchParams.set(k, v);
  return url.toString();
}
