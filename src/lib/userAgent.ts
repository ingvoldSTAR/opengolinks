// What a visitor's browser says about itself, boiled down to a few broad names for reports.
// Only the broad name is ever stored (never the user agent text), so nothing here can single a visitor out.
// No imports on purpose, so this stays easy to test.

/** The operating system family, or null when it is not one worth naming. Order matters: Android and iOS user agents also say Linux and Mac. */
export function osFromUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  if (/android/i.test(ua)) return "Android";
  if (/iphone|ipad|ipod|\bCPU (iPhone )?OS \d/i.test(ua)) return "iOS";
  if (/windows/i.test(ua)) return "Windows";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/macintosh|mac os x/i.test(ua)) return "macOS";
  if (/linux|x11|ubuntu|fedora|debian/i.test(ua)) return "Linux";
  return null;
}

/**
 * The browser family, or null. Order matters again: Edge, Opera, Samsung and the in-app browsers also say Chrome or Safari,
 * and Chrome also says Safari.
 */
export function browserFromUserAgent(ua: string | null | undefined): string | null {
  if (!ua) return null;
  if (/edg(e|a|ios)?\//i.test(ua)) return "Edge";
  if (/opr\/|opera|opios/i.test(ua)) return "Opera";
  if (/samsungbrowser/i.test(ua)) return "Samsung Internet";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/\bFBAN|\bFBAV|FB_IAB|instagram/i.test(ua)) return "Facebook / Instagram app";
  if (/linkedinapp/i.test(ua)) return "LinkedIn app";
  if (/chrome|crios|chromium/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua)) return "Safari";
  return null;
}

/**
 * The visitor's first preferred language from an Accept-Language header, as a lower-case language code only ("en-SG" gives "en").
 * Null when the header is missing, empty, a wildcard or not a language.
 */
export function languageFromAcceptLanguage(header: string | null | undefined): string | null {
  if (!header) return null;
  // Entries look like "en-SG,en;q=0.9,zh;q=0.8"; browsers list the preferred one first, but q values rule when they differ.
  let best: { lang: string; q: number } | null = null;
  for (const entry of header.split(",").slice(0, 12)) {
    const [tag, ...params] = entry.trim().split(";");
    const lang = tag.trim().toLowerCase().split("-")[0];
    if (!/^[a-z]{2,3}$/.test(lang)) continue;
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    if (!Number.isFinite(q) || q <= 0) continue;
    if (!best || q > best.q) best = { lang, q };
  }
  return best?.lang ?? null;
}
