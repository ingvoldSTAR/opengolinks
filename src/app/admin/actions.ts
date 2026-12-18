"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { adminOnlyError, checkPassword, currentRole, endSession, requireAdmin, sessionIdentity, startSession } from "@/lib/auth";
import { currentHost, isAdminHost } from "@/lib/host";
import { safeNext } from "@/lib/nav";
import { passwordLoginEnabled } from "@/lib/providers";
import { addDomainWithDefaults } from "@/lib/domainSetup";
import { refreshFavicon } from "@/lib/favicon";
import { listGrants, revokeGrant } from "@/lib/oauth";
import { cleanDark, cleanLight, saveQrColours, type QrKind } from "@/lib/qrColours";
import { loginSucceeded, startLoginAttempt } from "@/lib/ratelimit";
import { CSV_MAX_BYTES, csvRecords } from "@/lib/csv";
import { planImport, type ImportRecord } from "@/lib/import";
import { toCsv } from "@/lib/csvExport";
import { SHORTENER_MAX_BYTES, planConversion, readExport } from "@/lib/shortenerImport";
import {
  SlugTakenError,
  createLink,
  deleteDomain,
  deleteLink,
  existingImportMap,
  existingLinkMap,
  importLinks,
  listDomains,
  markDomainLive,
  updateDomain,
  updateLink,
} from "@/lib/links";
import {
  addItem,
  createGallery,
  deleteGallery,
  deleteItem,
  getGallery,
  getItem,
  moveItem,
  setItemHidden,
  updateGallery,
  updateItem,
} from "@/lib/galleries";
import { NETWORKS } from "@/lib/gallery-icons";
import {
  BUTTON_STYLES,
  hexColour,
  safeImageSrc,
  safeLinkUrl,
  youtubeId,
  type ButtonStyle,
  type ItemKind,
} from "@/lib/gallery-render";
import { RebrandlyError, fetchAllLinks, rebrandlyRecords } from "@/lib/rebrandly";
import { UTM_KEYS, cleanUtmValue, type Utm } from "@/lib/utm";
import {
  parseOptionalUrl,
  parseRedirectCode,
  parseSlug,
  parseUrl,
  randomSlug,
} from "@/lib/validate";

type State = { error?: string; ok?: string; details?: string[]; download?: { filename: string; content: string } } | undefined;

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const utmFromForm = (fd: FormData): Utm =>
  Object.fromEntries(UTM_KEYS.map((k) => [k, cleanUtmValue(String(fd.get(k) ?? ""))])) as Utm;
const code = (e: unknown) => (e as { code?: string } | null)?.code;

export async function loginAction(_prev: State, fd: FormData): Promise<State> {
  if (!isAdminHost(await currentHost())) notFound();
  if (!passwordLoginEnabled()) return { error: "Password sign-in is switched off. Use one of the other sign-in options." };
  const gate = await startLoginAttempt();
  if (!gate.allowed) return { error: gate.message };
  if (!checkPassword(String(fd.get("password") ?? ""))) {
    await new Promise((r) => setTimeout(r, 600));
    return { error: "Incorrect password." };
  }
  await loginSucceeded(gate.clientKey);
  await startSession();
  redirect(safeNext(fd.get("next")) ?? "/admin");
}

export async function logoutAction() {
  await endSession();
  redirect("/admin/login");
}

export async function createLinkAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();

  const domainId = Number(fd.get("domain_id"));
  if (!Number.isInteger(domainId) || domainId <= 0) return { error: "Choose a domain." };

  const dest = parseUrl(text(fd, "destination"));
  if (!dest.ok) return { error: dest.error };

  let slug: string | null = null;
  if (text(fd, "slug")) {
    const parsed = parseSlug(text(fd, "slug"));
    if (!parsed.ok) return { error: parsed.error };
    slug = parsed.value;
  }

  let id: number;
  try {
    id = await createLink({
      domainId,
      slug,
      destination: dest.value,
      title: text(fd, "title") || null,
      notes: null,
      redirectCode: 302,
      utm: utmFromForm(fd),
    });
  } catch (e) {
    if (e instanceof SlugTakenError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin");
  redirect(`/admin/links/${id}?created=1`);
}

export async function updateLinkAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const id = Number(fd.get("id"));
  const dest = parseUrl(text(fd, "destination"));
  if (!dest.ok) return { error: dest.error };
  await updateLink(id, {
    destination: dest.value,
    title: text(fd, "title") || null,
    notes: text(fd, "notes") || null,
    redirectCode: parseRedirectCode(text(fd, "redirect_code")),
    utm: utmFromForm(fd),
  });
  revalidatePath("/admin");
  revalidatePath(`/admin/links/${id}`);
  return { ok: "Saved." };
}

export async function deleteLinkAction(fd: FormData) {
  await requireAdmin();
  await deleteLink(Number(fd.get("id")));
  revalidatePath("/admin");
  redirect("/admin");
}

export async function addDomainAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const denied = await adminOnlyError();
  if (denied) return denied;
  const added = await addDomainWithDefaults(text(fd, "host"));
  if (!added.ok) return { error: added.error };
  revalidatePath("/admin/domains");
  return { ok: added.home ? `${added.host} added. Visitors without a valid short link go to ${added.home}.` : `${added.host} added.` };
}

/** The browser could reach a domain, so it is working for visitors: stop pinning it to the top of the list. */
export async function confirmDomainLiveAction(id: number): Promise<void> {
  await requireAdmin();
  if ((await adminOnlyError()) || !Number.isInteger(id)) return;
  await markDomainLive(id);
}

/** Ends a connected app's access straight away. Anyone can end their own; admins can end anyone's. */
export async function revokeGrantAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const grantId = text(fd, "grant_id");
  if (!grantId || grantId.length > 100) return { error: "Unknown connection." };
  if ((await currentRole()) !== "admin") {
    const mine = (await listGrants((await sessionIdentity()) ?? "")).some((g) => g.grant_id === grantId);
    if (!mine) return { error: "You can only disconnect your own apps." };
  }
  await revokeGrant(grantId);
  revalidatePath("/admin/connections");
  return { ok: "Disconnected." };
}

/** Saves QR colours for a link or gallery, optionally for every QR code on its domain. */
export async function saveQrColoursAction(kind: QrKind, id: number, dark: string, light: string, applyToDomain: boolean): Promise<State> {
  await requireAdmin();
  if ((kind !== "link" && kind !== "gallery") || !Number.isInteger(id)) return { error: "Unknown QR code." };
  const saved = await saveQrColours(kind, id, cleanDark(dark), cleanLight(light), applyToDomain === true);
  if (!saved) return { error: "That item no longer exists." };
  revalidatePath("/admin", "layout");
  return { ok: applyToDomain ? `Saved for every QR code on ${saved.host}.` : "Saved for this QR code only." };
}

export async function refreshFaviconAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const denied = await adminOnlyError();
  if (denied) return denied;
  const id = Number(fd.get("id"));
  const domain = (await listDomains()).find((d) => d.id === id);
  if (!domain) return { error: "That domain no longer exists." };
  const trace: string[] = [];
  const found = await refreshFavicon(domain.id, domain.host, trace);
  revalidatePath("/admin", "layout");
  if (found) return { ok: "Icon updated." };
  console.error("[favicon]", domain.host, trace.join(" | "));
  return {
    error: `No icon found for ${domain.host}. The monogram stays. What the server saw: ${trace.slice(0, 4).join("; ") || "no page or icon link found"}.`,
  };
}

export async function updateDomainAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const denied = await adminOnlyError();
  if (denied) return denied;
  const root = parseOptionalUrl(text(fd, "root_redirect_url"), "Root redirect");
  if (!root.ok) return { error: root.error };
  const nf = parseOptionalUrl(text(fd, "not_found_url"), "Not found redirect");
  if (!nf.ok) return { error: nf.error };
  const keepPath = fd.get("keep_path") === "on";
  if (keepPath && !nf.value) return { error: "To keep the path, say where visitors should be sent: fill in the address for short links that do not exist." };
  // Only meaningful together with keeping the path.
  const keepSlugOnly = keepPath && fd.get("keep_slug_only") === "on";
  await updateDomain(Number(fd.get("id")), root.value, nf.value, keepPath, keepSlugOnly);
  revalidatePath("/admin/domains");
  return { ok: "Saved." };
}

export async function deleteDomainAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const denied = await adminOnlyError();
  if (denied) return denied;
  try {
    await deleteDomain(Number(fd.get("id")));
  } catch (e) {
    if (code(e) === "23001" || code(e) === "23503") return { error: "This domain still has links or galleries. Delete them first." };
    throw e;
  }
  revalidatePath("/admin/domains");
  return { ok: "Removed." };
}

/* ---------- Import ---------- */

const SHOW_LIMIT = 40;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Plans the records and, unless it is a preview, saves them. Every import source ends here, so they follow
 * the same rules and report the same way. `lead` opens the report, for example "Rebrandly returned 12 links".
 */
async function runImport(args: {
  lead: string;
  records: ImportRecord[];
  liftUtm: boolean;
  dryRun: boolean;
  notes?: string[];
}): Promise<State> {
  const { lead, records, liftUtm, dryRun, notes = [] } = args;

  let plan: ReturnType<typeof planImport>;
  let created: number;
  try {
    const domains = new Map((await listDomains()).map((d) => [d.host, d.id]));
    plan = planImport(records, domains, await existingLinkMap(), { liftUtm });
    created = dryRun ? plan.create.length : await importLinks(plan.create);
  } catch (e) {
    // Without this, a database or data problem surfaces as a bare 500 and a crashed form.
    const reason = e instanceof Error ? e.message : "unknown error";
    console.error("[import] database step failed:", reason);
    // The reason can quote a value from the data, so it stays in the log. The import is a single statement: nothing was saved.
    return {
      error: `${lead}, but they could not be ${dryRun ? "checked" : "saved"}. Nothing was saved, so you can run the import again. The server log has the reason.`,
    };
  }
  if (!dryRun) {
    revalidatePath("/admin");
    revalidatePath("/admin/campaigns");
  }

  const perDomain = new Map<string, number>();
  for (const l of plan.create) perDomain.set(l.host, (perDomain.get(l.host) ?? 0) + 1);

  const details: string[] = [`${lead}.`, ...notes];
  for (const [host, n] of perDomain) details.push(`${host}: ${n} ${dryRun ? "to import" : "imported"}`);
  if (plan.alreadyThere) details.push(`${plan.alreadyThere} already here with the same destination (skipped).`);
  if (plan.utmLifted) details.push(`${plan.utmLifted} had utm_ values in the destination, moved to the campaign fields.`);
  for (const [host, n] of plan.unknownDomains) {
    details.push(`${n} on ${host}: not imported, because that domain is not added here. Add it on the Domains page, then run this again.`);
  }
  for (const s of plan.skipped.slice(0, SHOW_LIMIT)) details.push(`${s.link}: skipped, ${s.reason}.`);
  if (plan.skipped.length > SHOW_LIMIT) details.push(`...and ${plan.skipped.length - SHOW_LIMIT} more skipped.`);

  return dryRun
    ? { ok: `Preview only: ${plural(created, "link", "links")} would be imported. Untick "Preview only" and press Import to do it.`, details }
    : { ok: `Imported ${plural(created, "link", "links")}.`, details };
}

/** One-off import of an existing Rebrandly workspace. The API key is used for this request only and never stored. */
export async function importRebrandlyAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();

  const apiKey = text(fd, "api_key");
  if (!apiKey) return { error: "Paste your Rebrandly API key." };
  const workspace = text(fd, "workspace") || null;
  const dryRun = fd.get("dry_run") === "on";
  const liftUtm = fd.get("lift_utm") === "on";

  let fetched;
  try {
    fetched = await fetchAllLinks(apiKey, workspace);
  } catch (e) {
    if (e instanceof RebrandlyError) return { error: e.message };
    console.error("[import] unexpected failure:", e instanceof Error ? e.message : "unknown");
    return { error: "The import failed unexpectedly. Check the server logs." };
  }

  return runImport({
    lead: `Rebrandly returned ${plural(fetched.links.length, "link", "links")}`,
    records: rebrandlyRecords(fetched.links),
    liftUtm,
    dryRun,
    notes: fetched.truncated ? ["Stopped at 20,000 links. Run it again after this batch is imported."] : [],
  });
}

/** Import from an uploaded CSV file (see csv.ts for the columns). Nothing is stored apart from the links themselves. */
export async function importCsvAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();

  const file = fd.get("csv_file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > CSV_MAX_BYTES) {
    return { error: `That file is over ${CSV_MAX_BYTES / 1_000_000} MB. Split it into smaller files and import them one at a time.` };
  }
  const dryRun = fd.get("dry_run") === "on";

  let parsed: ReturnType<typeof csvRecords>;
  try {
    parsed = csvRecords(await file.text());
  } catch (e) {
    console.error("[import] could not read the CSV file:", e instanceof Error ? e.message : "unknown");
    return { error: "That file could not be read. Save it as a CSV file in UTF-8 and try again." };
  }
  if (!parsed.ok) return { error: parsed.error };

  return runImport({
    lead: `The file has ${plural(parsed.records.length, "row", "rows")}`,
    records: parsed.records,
    liftUtm: false,
    dryRun,
    notes: parsed.ignoredColumns.length > 0 ? [`Ignored columns: ${parsed.ignoredColumns.join(", ")}.`] : [],
  });
}

/**
 * One-off import from another link shortener (Bitly, Short.io, TinyURL and others): a CSV export or a pasted list.
 * The links are created on one of this app's domains, keeping each old back-half where possible.
 */
export async function importShortenerAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const denied = await adminOnlyError();
  if (denied) return denied;

  const domainId = Number(fd.get("domain_id"));
  const domains = new Map((await listDomains()).map((d) => [d.host, d.id]));
  if (!Number.isInteger(domainId) || ![...domains.values()].includes(domainId)) return { error: "Choose the domain the links should go on. Add it on the Domains page first if it is not listed." };
  const keepBackHalves = fd.get("back_halves") !== "new";
  const dryRun = fd.get("dry_run") === "on";
  const liftUtm = fd.get("lift_utm") === "on";

  const file = fd.get("file");
  let raw = "";
  if (file instanceof File && file.size > 0) {
    if (file.size > SHORTENER_MAX_BYTES) return { error: `That file is over ${Math.round(SHORTENER_MAX_BYTES / 1000)} KB. Split it and import the parts one at a time.` };
    raw = await file.text();
  } else {
    raw = String(fd.get("pasted") ?? "");
    if (raw.length > SHORTENER_MAX_BYTES) return { error: `That is over ${Math.round(SHORTENER_MAX_BYTES / 1000)} KB of text. Split it and import the parts one at a time.` };
  }

  const read = readExport(raw);
  if (!read.ok) return { error: read.error };

  let plan: ReturnType<typeof planConversion>;
  let created: number;
  try {
    plan = planConversion(read.links, domains, await existingLinkMap(), await existingImportMap(), { targetDomainId: domainId, keepBackHalves, liftUtm });
    created = dryRun ? plan.create.length : await importLinks(plan.create);
  } catch (e) {
    const reason = e instanceof Error ? e.message : "unknown error";
    console.error("[import] shortener import failed:", reason);
    // The reason can quote a value from the file, so it stays in the log. The import is a single statement: nothing was saved.
    return { error: `The ${read.links.length} links could not be ${dryRun ? "checked" : "saved"}. Nothing was saved, so you can run the import again. The server log has the reason.` };
  }
  if (!dryRun) {
    revalidatePath("/admin");
    revalidatePath("/admin/campaigns");
  }

  const perDomain = new Map<string, number>();
  for (const l of plan.create) perDomain.set(l.host, (perDomain.get(l.host) ?? 0) + 1);
  const details: string[] = [`Read ${plural(read.links.length, "link", "links")}.`];
  for (const [host, n] of perDomain) details.push(`${host}: ${n} ${dryRun ? "to import" : "imported"}`);
  if (plan.renamed) details.push(`${plan.renamed} get a new back-half, because the old one could not be kept here (taken, or it uses characters this app does not support).`);
  if (!read.hasShortAddresses) details.push("The list has no short addresses, so every link gets a new random back-half.");
  if (plan.alreadyThere) details.push(`${plan.alreadyThere} already here (skipped).`);
  if (plan.repeated) details.push(`${plan.repeated} repeated an earlier row of this file (skipped).`);
  if (plan.utmLifted) details.push(`${plan.utmLifted} had utm_ values in the destination, moved to the campaign fields.`);
  if (read.unreadableDates) details.push(`${read.unreadableDates} had a created date that could not be read (or was in the future), so they get today's date.`);
  if (read.ignoredColumns.length) details.push(`Columns not used: ${read.ignoredColumns.join(", ")}.`);
  for (const s of plan.skipped.slice(0, SHOW_LIMIT)) details.push(`${s.link}: skipped, ${s.reason}.`);
  if (plan.skipped.length > SHOW_LIMIT) details.push(`...and ${plan.skipped.length - SHOW_LIMIT} more skipped.`);

  // The old-to-new list is what you need to replace links in documents and emails. It exists only for a real import, because a
  // preview cannot know the random back-halves it will hand out. Links brought over by an earlier run are listed too, so running
  // the same file again always gives the complete list.
  const listed = plan.create.length + plan.already.length;
  const download = dryRun || listed === 0
    ? undefined
    : {
        filename: "old-to-new-links.csv",
        content: toCsv(
          ["Old short link", "New short link", "Destination", "Back-half"],
          [
            ...plan.already.map((l) => [l.from ?? "", `${l.host}/${l.slug}`, l.destination, l.kept ? "kept" : "new"]),
            ...plan.create.map((l) => [l.from ?? "", `${l.host}/${l.slug}`, l.destination, l.renamed || !l.from ? "new" : "kept"]),
          ],
        ),
      };

  return dryRun
    ? { ok: `Preview only: ${plural(created, "link", "links")} would be imported. Untick "Preview only" and press Import to do it.`, details }
    : { ok: `Imported ${plural(created, "link", "links")}.`, details, download };
}

/* ---------- Galleries (link-in-bio pages) ---------- */

const MAX_UPLOAD_BYTES = 250_000;
const UPLOAD_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

type ImageResult = { ok: true; value: string | null } | { ok: false; error: string };

/** An image from an upload (stored as a small data URL), a pasted https URL, or the current value when neither is given. */
async function readImage(fd: FormData, field: string, current: string | null): Promise<ImageResult> {
  const file = fd.get(`${field}_file`);
  if (file instanceof File && file.size > 0) {
    if (!UPLOAD_TYPES.includes(file.type)) return { ok: false, error: "Upload a PNG, JPEG, WebP or GIF image." };
    if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "That image is over 250 KB. Shrink it, or paste a link to an image hosted elsewhere." };
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    return { ok: true, value: `data:${file.type};base64,${data}` };
  }
  const url = text(fd, `${field}_url`);
  if (url) {
    const safe = safeImageSrc(url);
    if (!safe || !safe.startsWith("https:")) return { ok: false, error: "Image links must start with https://." };
    return { ok: true, value: safe };
  }
  if (fd.get(`${field}_remove`) === "on") return { ok: true, value: null };
  return { ok: true, value: current };
}

function galleryPaths(id: number) {
  revalidatePath("/admin/galleries");
  revalidatePath(`/admin/galleries/${id}`);
}

export async function createGalleryAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const domainId = Number(fd.get("domain_id"));
  if (!Number.isInteger(domainId) || domainId <= 0) return { error: "Choose a domain." };
  const title = text(fd, "title");
  if (!title) return { error: "Give the gallery a title." };
  if (title.length > 80) return { error: "Keep the title under 80 characters." };

  let slug: string;
  if (text(fd, "slug")) {
    const parsed = parseSlug(text(fd, "slug"));
    if (!parsed.ok) return { error: parsed.error };
    slug = parsed.value;
  } else {
    slug = randomSlug();
  }

  let id: number;
  try {
    id = await createGallery({ domainId, slug, title });
  } catch (e) {
    if (e instanceof SlugTakenError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin/galleries");
  redirect(`/admin/galleries/${id}`);
}

export async function updateGalleryAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const id = Number(fd.get("id"));
  const gallery = Number.isInteger(id) ? await getGallery(id) : null;
  if (!gallery) return { error: "That gallery no longer exists." };

  const title = text(fd, "title");
  if (!title) return { error: "Give the gallery a title." };
  if (title.length > 80) return { error: "Keep the title under 80 characters." };
  const bio = text(fd, "bio");
  if (bio.length > 500) return { error: "Keep the bio under 500 characters." };
  const footer = text(fd, "footer");
  if (footer.length > 200) return { error: "Keep the footer under 200 characters." };

  const colours: Record<string, string> = {};
  for (const key of ["bg_color", "text_color", "button_color", "button_text_color"]) {
    const v = text(fd, key);
    if (!/^#[0-9a-fA-F]{6}$/.test(v)) return { error: "Colours must be six-digit hex values such as #004ba8." };
    colours[key] = hexColour(v, "#000000");
  }
  const style = text(fd, "button_style") as ButtonStyle;
  if (!BUTTON_STYLES.includes(style)) return { error: "Choose a button style." };

  const avatar = await readImage(fd, "avatar", gallery.avatar);
  if (!avatar.ok) return { error: avatar.error };

  await updateGallery(id, {
    title,
    bio: bio || null,
    avatar: avatar.value,
    bg_color: colours.bg_color,
    text_color: colours.text_color,
    button_color: colours.button_color,
    button_text_color: colours.button_text_color,
    button_style: style,
    footer: footer || null,
    published: fd.get("published") === "on",
  });
  galleryPaths(id);
  return { ok: "Saved." };
}

export async function deleteGalleryAction(fd: FormData) {
  await requireAdmin();
  await deleteGallery(Number(fd.get("id")));
  revalidatePath("/admin/galleries");
  redirect("/admin/galleries");
}

type ItemInput = { label: string | null; url: string | null; image: string | null; network: string | null };

/** Validates the fields that matter for an item's kind. */
async function readItem(kind: ItemKind, fd: FormData, currentImage: string | null): Promise<{ ok: true; value: ItemInput } | { ok: false; error: string }> {
  const label = text(fd, "label");
  const url = text(fd, "url");
  if (label.length > 120) return { ok: false, error: "Keep the label under 120 characters." };

  if (kind === "link") {
    if (!label) return { ok: false, error: "Give the button a label." };
    const safe = safeLinkUrl(url);
    if (!safe) return { ok: false, error: "The button needs a full web address, such as https://example.com." };
    return { ok: true, value: { label, url: safe, image: null, network: null } };
  }
  if (kind === "social") {
    const network = text(fd, "network");
    if (!(NETWORKS as readonly string[]).includes(network)) return { ok: false, error: "Choose a network." };
    const safe = safeLinkUrl(url);
    if (!safe) return { ok: false, error: "Enter the profile address (https://...) or, for email, the address itself." };
    return { ok: true, value: { label: null, url: safe, image: null, network } };
  }
  if (kind === "image") {
    const img = await readImage(fd, "image", currentImage);
    if (!img.ok) return { ok: false, error: img.error };
    if (!img.value) return { ok: false, error: "Upload an image or paste a link to one." };
    let target: string | null = null;
    if (url) {
      target = safeLinkUrl(url);
      if (!target) return { ok: false, error: "The link on the image must be a full web address." };
    }
    return { ok: true, value: { label: label || null, url: target, image: img.value, network: null } };
  }
  // video
  if (!youtubeId(url)) return { ok: false, error: "Paste a YouTube link, such as https://www.youtube.com/watch?v=..." };
  return { ok: true, value: { label: label || null, url, image: null, network: null } };
}

export async function addItemAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const galleryId = Number(fd.get("gallery_id"));
  if (!Number.isInteger(galleryId) || !(await getGallery(galleryId))) return { error: "That gallery no longer exists." };
  const kind = text(fd, "kind") as ItemKind;
  if (!["link", "social", "image", "video"].includes(kind)) return { error: "Choose what to add." };

  const item = await readItem(kind, fd, null);
  if (!item.ok) return { error: item.error };
  await addItem(galleryId, { kind, ...item.value });
  galleryPaths(galleryId);
  return { ok: "Added." };
}

export async function updateItemAction(_prev: State, fd: FormData): Promise<State> {
  await requireAdmin();
  const id = Number(fd.get("id"));
  const existing = Number.isInteger(id) ? await getItem(id) : null;
  if (!existing) return { error: "That item no longer exists." };

  const item = await readItem(existing.kind, fd, existing.image);
  if (!item.ok) return { error: item.error };
  await updateItem(id, item.value);
  galleryPaths(existing.gallery_id);
  return { ok: "Saved." };
}

async function withItem(fd: FormData, fn: (id: number) => Promise<void>) {
  await requireAdmin();
  const id = Number(fd.get("id"));
  const item = Number.isInteger(id) ? await getItem(id) : null;
  if (!item) return;
  await fn(id);
  galleryPaths(item.gallery_id);
}

export async function moveItemAction(fd: FormData) {
  await withItem(fd, (id) => moveItem(id, fd.get("direction") === "up" ? -1 : 1));
}

export async function toggleItemAction(fd: FormData) {
  await withItem(fd, async (id) => setItemHidden(id, fd.get("hide") === "1"));
}

export async function deleteItemAction(fd: FormData) {
  await withItem(fd, deleteItem);
}
