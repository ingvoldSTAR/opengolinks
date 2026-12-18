// Moving links from another shortener (Bitly, Short.io, TinyURL, Ow.ly, anything that can export a list) onto your own domain.
// Reads a CSV export or a plain list of addresses and works out what to create. No database or network access, so it is easy to test.

import { CSV_MAX_ROWS, parseCsv } from "./csv";
import { GALLERY_MARKER, stripNul, type PlanItem } from "./import";
import { extractUtm, type Utm } from "./utm";
import { parseSlug, parseUrl, randomSlug } from "./validate";

/** The file is read into memory, and a form post is limited in size, so both limits are checked first. The row limit is the CSV import's. */
export const SHORTENER_MAX_BYTES = 800_000;
export const SHORTENER_MAX_ROWS = CSV_MAX_ROWS;

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

/* ---------- Reading the file ---------- */

/** One link as the old shortener knew it. Only `destination` is required. */
export type SourceLink = {
  /** The old short address as written in the file, if the file has one ("bit.ly/3xyz"). */
  short: string | null;
  /** Host and back-half of that address, when they could be read. */
  host: string | null;
  backHalf: string | null;
  destination: string;
  title: string | null;
  createdAt: string | null;
  clicks: number | null;
  /** Where in the file this came from, for messages. */
  row: number;
};

// Names exporters use for each kind of column. Compared after lower-casing, with spaces and hyphens read as underscores.
const COLUMN_NAMES = {
  destination: ["destination", "destination_url", "long_url", "longurl", "long_link", "long", "original_url", "original", "target", "target_url", "url", "full_url"],
  short: ["short_url", "shorturl", "short_link", "shortlink", "short", "bitlink", "bit_link", "link", "shortened_url", "tiny_url", "tinyurl"],
  slug: ["slug", "slashtag", "back_half", "backhalf", "custom_back_half", "keyword", "alias", "path"],
  domain: ["domain", "short_domain", "host"],
  title: ["title", "name"],
  created: ["created", "created_at", "created_date", "date_created", "created_on", "date"],
  clicks: ["clicks", "total_clicks", "click_count", "clicks_total"],
} as const;
type Column = keyof typeof COLUMN_NAMES;

const columnName = (raw: string) => raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
/**
 * Whitespace, control and invisible formatting characters (zero-width, right-to-left overrides) cannot be read back from a
 * note, and a null byte cannot be stored at all. They are written as %-codes, so "sp.ly/a b" is remembered as "sp.ly/a%20b".
 */
const encodeUnsafe = (s: string) => s.normalize("NFC").replace(/[\s\p{Cc}\p{Cf}]/gu, (ch) => encodeURIComponent(ch));
/** Longest domain a cell may hold; a real host name is at most 253 characters. */
const DOMAIN_CELL_MAX = 255;
const looksLikeAddress = (s: string) => /^https?:\/\/\S+$/i.test(s.trim());

const EARLIEST_CREATED = Date.UTC(1990, 0, 1);

/**
 * A creation date from an export as an ISO string, or null when it cannot be trusted: not a date, no four-digit year
 * (JavaScript would read "1" as the year 2000), before 1990, or more than a day in the future. Postgres rejects
 * years such as 0000 and +275760 outright, which would otherwise fail a whole import.
 */
export function parseCreatedAt(raw: string): string | null {
  if (!/\b(?:19|20)\d{2}\b/.test(raw)) return null;
  const ms = new Date(raw).getTime();
  if (!Number.isFinite(ms) || ms < EARLIEST_CREATED || ms > Date.now() + 86_400_000) return null;
  return new Date(ms).toISOString();
}

/** Host and first path part of a short address; it may be written without https://. */
export function splitShortAddress(raw: string): { host: string; backHalf: string } | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    if (!url.hostname.includes(".")) return null;
    const first = url.pathname.split("/").filter(Boolean)[0] ?? "";
    let backHalf = first;
    try {
      backHalf = decodeURIComponent(first);
    } catch {
      // keep the text as written
    }
    backHalf = stripNul(backHalf); // %00 decodes to a null byte
    return { host: url.hostname.toLowerCase().replace(/^www\./, ""), backHalf };
  } catch {
    return null;
  }
}

/**
 * Reads an export. With a header row, the columns are found by name (see COLUMN_NAMES); only a destination column is required.
 * With no header row, a file of one address per line is read as a list of destinations.
 */
export function readExport(input: string): Result<{ links: SourceLink[]; ignoredColumns: string[]; hasShortAddresses: boolean; unreadableDates: number }> {
  const text = stripNul(input).replace(/^﻿/, "");
  if (!text.trim()) return { ok: false, error: "There is nothing to import: the file or the pasted text is empty." };

  // Exports come comma-, semicolon- or tab-separated (tabs when pasted from a spreadsheet). Decide from the first line.
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const delimiter = [",", ";", "\t"].map((d) => ({ d, n: firstLine.split(d).length })).sort((a, b) => b.n - a.n)[0].d;
  const parsed = parseCsv(text, delimiter);
  if (!parsed.ok) return parsed;
  const rows = parsed.rows;

  const header = rows[0].map(columnName);
  // The names are tried in the order listed, so the most specific one wins when a file has several.
  const find = (kind: Column) => {
    for (const name of COLUMN_NAMES[kind]) {
      const at = header.indexOf(name);
      if (at >= 0) return at;
    }
    return -1;
  };

  // A first row that is itself an address means there is no header: a plain list.
  if (rows[0].length === 1 && looksLikeAddress(rows[0][0])) {
    const links: SourceLink[] = [];
    rows.forEach((cells, n) => {
      const value = (cells[0] ?? "").trim();
      if (value) links.push({ short: null, host: null, backHalf: null, destination: value, title: null, createdAt: null, clicks: null, row: n + 1 });
    });
    return { ok: true, links, ignoredColumns: [], hasShortAddresses: false, unreadableDates: 0 };
  }

  const destIndex = find("destination");
  if (destIndex < 0) {
    return {
      ok: false,
      error: `Could not find a column with the long (destination) address. The first row should name the columns; use a name such as long_url, destination or url. Found: ${header.filter(Boolean).join(", ") || "nothing"}. To import a plain list, put one address on each line with no header.`,
    };
  }
  const idx = {
    short: find("short"),
    slug: find("slug"),
    domain: find("domain"),
    title: find("title"),
    created: find("created"),
    clicks: find("clicks"),
  };
  // The same column cannot serve two purposes ("link" read as both the short and long address).
  const used = new Set<number>([destIndex]);
  for (const k of ["short", "slug", "domain", "title", "created", "clicks"] as const) {
    if (idx[k] >= 0 && used.has(idx[k])) idx[k] = -1;
    else if (idx[k] >= 0) used.add(idx[k]);
  }
  const ignoredColumns = header.filter((h, i) => h && !used.has(i));

  const links: SourceLink[] = [];
  let unreadableDates = 0;
  rows.slice(1).forEach((cells, n) => {
    if (cells.every((c) => c.trim() === "")) return;
    const get = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const short = get(idx.short) || null;
    const fromShort = short ? splitShortAddress(short) : null;
    const slugColumn = get(idx.slug);
    // Plain string methods, not a regex: ".*$" on a cell full of slashes made a hostile file take minutes.
    let domainColumn = get(idx.domain).slice(0, DOMAIN_CELL_MAX).toLowerCase().replace(/^https?:\/\//, "");
    const slash = domainColumn.indexOf("/");
    if (slash >= 0) domainColumn = domainColumn.slice(0, slash);
    domainColumn = domainColumn.replace(/^www\./, "");
    const created = get(idx.created);
    const createdAt = created ? parseCreatedAt(created) : null;
    if (created && !createdAt) unreadableDates++;
    const clicks = Number(get(idx.clicks).replace(/[, ]/g, ""));
    links.push({
      short,
      host: domainColumn || fromShort?.host || null,
      backHalf: slugColumn || fromShort?.backHalf || null,
      destination: get(destIndex),
      title: get(idx.title) || null,
      createdAt,
      clicks: Number.isFinite(clicks) && clicks > 0 ? Math.floor(clicks) : null,
      row: n + 2, // the header is row 1
    });
  });
  if (links.length === 0) return { ok: false, error: "The file has a header row but no links below it." };
  return { ok: true, links, ignoredColumns, hasShortAddresses: idx.short >= 0 || idx.slug >= 0, unreadableDates };
}

/* ---------- Deciding what to create ---------- */

/** A link that is already here, with the address it has now, so the old-to-new list can include it. */
export type AlreadyThere = { from: string | null; host: string; slug: string; destination: string; kept: boolean };

export type Conversion = {
  create: (PlanItem & { from: string | null; renamed: boolean })[];
  skipped: { link: string; reason: string }[];
  alreadyThere: number;
  already: AlreadyThere[];
  /** Rows that repeat an earlier row of the same file (same old address, same destination). */
  repeated: number;
  utmLifted: number;
  /** Links that will be given a new back-half because the old one could not be kept. */
  renamed: number;
};

export type ConversionOptions = {
  /** Where links go unless their old address is already on one of your own domains. */
  targetDomainId: number;
  /** Keep each old back-half when it can be kept; otherwise every link gets a new random one. */
  keepBackHalves: boolean;
  liftUtm: boolean;
  /** For tests; defaults to a random back-half. */
  random?: () => string;
};

/** What the note on an imported link starts with, so a second run can recognise links it already brought over. */
export function importNote(from: string | null, clicks: number | null): string {
  const base = from ? `Imported from ${from}.` : "Imported from a list of addresses.";
  return clicks ? `${base} Click total at import: ${clicks.toLocaleString("en-GB")}.` : base;
}

/** The old address a note says a link came from ("bit.ly/3xyz"), or null. */
export function importedFrom(notes: string | null): string | null {
  const m = /^Imported from (\S+?)\.(?: |$)/.exec(notes ?? "");
  return m ? m[1] : null;
}

/** A link a previous import brought over, as stored. */
export type ExistingImport = { slug: string; destination: string };

/**
 * domains: host -> id. existing: `${domainId}/${slug}` -> destination already stored.
 * existingImports: `${domainId}|${old address}` -> the links already brought over from that address. A note can be edited by any
 * member, so a link only counts as already imported when its destination matches too.
 */
export function planConversion(
  links: SourceLink[],
  domains: Map<string, number>,
  existing: Map<string, string>,
  existingImports: Map<string, ExistingImport[]>,
  opts: ConversionOptions,
): Conversion {
  const plan: Conversion = { create: [], skipped: [], alreadyThere: 0, already: [], repeated: 0, utmLifted: 0, renamed: 0 };
  const random = opts.random ?? (() => randomSlug(6));
  const taken = new Set(existing.keys()); // every (domain, slug) in use, including ones this run has claimed
  const hostById = new Map([...domains].map(([host, id]) => [id, host]));
  const seen = new Map<string, string>(); // `${domainId}|${old address}` -> destination, for rows of this file already planned

  for (const link of links) {
    const label = link.short ?? (link.destination.length > 60 ? link.destination.slice(0, 57) + "..." : link.destination);
    const dest = parseUrl(link.destination);
    if (!dest.ok) {
      plan.skipped.push({ link: label, reason: `destination is not a valid http(s) address (row ${link.row})` });
      continue;
    }

    // With "move utm_ values" on, the destination that gets stored is the one without them. A link stored by an earlier run may
    // hold either form whatever the option is now, so both count as the same destination.
    const lifted = extractUtm(dest.value);
    const lift = opts.liftUtm && lifted.found;
    const destination = lift ? lifted.destination : dest.value;
    const utm: Utm = lift ? lifted.utm : { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };
    const sameDestination = (stored: string) => stored === dest.value || stored === lifted.destination;

    // The old address's own domain, when it is one of yours: the address stays the same, so printed codes keep working.
    const ownDomainId = link.host ? domains.get(link.host) : undefined;
    const domainId = ownDomainId ?? opts.targetDomainId;
    // What the note and the old-to-new list say the link came from. Characters that cannot be read back are written as %-codes.
    const from = link.host && link.backHalf ? encodeUnsafe(`${link.host}/${link.backHalf}`) : null;
    const origin = from ?? (link.short ? encodeUnsafe(link.short) : null);
    const host = hostById.get(domainId) ?? "";
    const oldBackHalf = link.backHalf ? parseSlug(link.backHalf) : null;

    const markAlready = (slug: string, stored: string) => {
      plan.alreadyThere++;
      plan.already.push({ from: origin, host, slug, destination: stored, kept: Boolean(oldBackHalf?.ok && oldBackHalf.value === slug) });
    };

    if (origin) {
      const hit = existingImports.get(`${domainId}|${origin}`)?.find((e) => sameDestination(e.destination));
      if (hit) {
        markAlready(hit.slug, hit.destination);
        continue;
      }
      const earlier = seen.get(`${domainId}|${origin}`);
      if (earlier !== undefined) {
        if (earlier === destination) plan.repeated++;
        else plan.skipped.push({ link: label, reason: "the same short address appears earlier in this file with a different destination" });
        continue;
      }
    }

    const wanted = opts.keepBackHalves && link.backHalf ? parseSlug(link.backHalf) : null;
    let slug: string | null = null;
    let renamed = false;

    if (ownDomainId !== undefined) {
      // Same address on your own domain: it must keep its back-half or it would not be the same link.
      if (!wanted || !wanted.ok) {
        plan.skipped.push({ link: label, reason: "its back-half is not supported here (letters, numbers, - and _ only, up to 64 characters, and not a reserved word)" });
        continue;
      }
      const key = `${domainId}/${wanted.value}`;
      const stored = existing.get(key);
      if (stored !== undefined) {
        if (stored === GALLERY_MARKER) plan.skipped.push({ link: label, reason: "that back-half is already used by a gallery here" });
        else if (sameDestination(stored)) markAlready(wanted.value, stored);
        else plan.skipped.push({ link: label, reason: "already exists here with a different destination (left untouched)" });
        continue;
      }
      if (taken.has(key)) {
        plan.skipped.push({ link: label, reason: "another link in this file already uses that back-half here (they differ only by capital letters)" });
        continue;
      }
      slug = wanted.value;
    } else {
      if (wanted?.ok) {
        const key = `${domainId}/${wanted.value}`;
        const stored = existing.get(key);
        if (stored !== undefined && sameDestination(stored)) {
          markAlready(wanted.value, stored);
          continue;
        }
        if (stored === undefined && !taken.has(key)) slug = wanted.value;
      }
      if (slug === null) {
        for (let tries = 0; tries < 30 && slug === null; tries++) {
          const candidate = random();
          if (!taken.has(`${domainId}/${candidate}`)) slug = candidate;
        }
        if (slug === null) {
          plan.skipped.push({ link: label, reason: "could not find a free back-half" });
          continue;
        }
        // Counted as renamed only when the old one was wanted but could not be kept (not when the choice was to make new ones).
        renamed = Boolean(opts.keepBackHalves && (link.backHalf || link.short));
        if (renamed) plan.renamed++;
      }
    }
    taken.add(`${domainId}/${slug}`);
    if (origin) seen.set(`${domainId}|${origin}`, destination);
    if (lift) plan.utmLifted++;

    plan.create.push({
      domainId,
      host,
      slug,
      destination,
      title: link.title?.trim() || null,
      notes: importNote(origin, link.clicks),
      createdAt: link.createdAt,
      utm,
      from: origin,
      renamed,
    });
  }
  return plan;
}
