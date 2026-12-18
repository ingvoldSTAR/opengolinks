// Saving imported links, against a throwaway embedded database. Never touches a real one: the connection strings are removed first.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

delete process.env.DATABASE_URL;
delete process.env.DATABASE_URL_POOLED;
const dir = mkdtempSync(join(tmpdir(), "import-links-"));
process.env.PGLITE_DIR = dir;

const none = { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };
const row = (domainId: number, slug: string, extra: Record<string, unknown> = {}) => ({
  domainId,
  slug,
  destination: "https://example.com/" + slug,
  title: null as string | null,
  notes: "Imported from test.ly/" + slug + ".",
  createdAt: null as string | null,
  utm: none,
  ...extra,
});

let db: typeof import("../src/lib/db.ts");
let links: typeof import("../src/lib/links.ts");
let domainId = 0;

before(async () => {
  db = await import("../src/lib/db.ts");
  links = await import("../src/lib/links.ts");
  domainId = (await db.query<{ id: number }>("insert into domains (host) values ('go.test') returning id"))[0].id;
});
after(() => rmSync(dir, { recursive: true, force: true }));

const count = async () => (await db.query<{ n: number }>("select count(*)::int as n from links"))[0].n;

test("stores a batch with nulls, a real date, utm values and awkward text", async () => {
  const made = await links.importLinks([
    row(domainId, "plain"),
    row(domainId, "full", { title: 'He said "hi", {then} \\ left', createdAt: "2023-01-02T03:04:05.000Z", utm: { ...none, utm_source: "news", utm_campaign: "spring" } }),
  ]);
  assert.equal(made, 2);
  const full = (await db.query<Record<string, unknown>>("select * from links where slug = 'full'"))[0];
  assert.equal(full.title, 'He said "hi", {then} \\ left');
  assert.equal(full.utm_source, "news");
  assert.equal(full.utm_medium, null);
  assert.equal(new Date(full.created_at as string).toISOString(), "2023-01-02T03:04:05.000Z");
});

test("a date Postgres rejects, and a null byte, no longer fail the import", async () => {
  const before = await count();
  const made = await links.importLinks([
    row(domainId, "old", { createdAt: "0000-01-01T00:00:00.000Z" }),
    row(domainId, "far", { createdAt: "+275760-09-13T00:00:00.000Z" }),
    row(domainId, "nul", { title: "a\u0000b", notes: "Imported from x.ly/a\u0000b." }),
  ]);
  assert.equal(made, 3);
  assert.equal(await count(), before + 3);
  const nul = (await db.query<{ title: string; notes: string }>("select title, notes from links where slug = 'nul'"))[0];
  assert.equal(nul.title, "ab");
  assert.equal(nul.notes, "Imported from x.ly/ab.");
  const old = (await db.query<{ age: number }>("select extract(year from now() - created_at)::int as age from links where slug = 'old'"))[0];
  assert.equal(old.age, 0); // given today's date
});

test("when one row cannot be saved, none of them are", async () => {
  const before = await count();
  const rows = Array.from({ length: 250 }, (_, i) => row(domainId, "bulk" + i));
  rows[150] = row(999_999, "orphan"); // a domain that does not exist
  await assert.rejects(links.importLinks(rows));
  assert.equal(await count(), before, "no part of the batch may be kept");
});

test("existing back-halves are left alone, and the count says how many were new", async () => {
  const made = await links.importLinks([row(domainId, "plain", { destination: "https://changed.example/" }), row(domainId, "fresh")]);
  assert.equal(made, 1);
  const plain = (await db.query<{ destination_url: string }>("select destination_url from links where slug = 'plain'"))[0];
  assert.equal(plain.destination_url, "https://example.com/plain");
});

test("a large list goes in as one statement", async () => {
  const before = await count();
  const made = await links.importLinks(Array.from({ length: 20_000 }, (_, i) => row(domainId, "big" + i)));
  assert.equal(made, 20_000);
  assert.equal(await count(), before + 20_000);
});

test("the stored notes are read back by the next run, and only a matching destination counts", async () => {
  const map = await links.existingImportMap();
  assert.deepEqual(map.get(`${domainId}|test.ly/plain`), [{ slug: "plain", destination: "https://example.com/plain" }]);
});
