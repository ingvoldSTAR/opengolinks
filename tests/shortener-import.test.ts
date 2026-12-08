import assert from "node:assert/strict";
import { test } from "node:test";
import { GALLERY_MARKER } from "../src/lib/import.ts";
import { importNote, importedFrom, planConversion, readExport, splitShortAddress } from "../src/lib/shortenerImport.ts";

const ok = (text: string) => {
  const r = readExport(text);
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r;
};
const domains = new Map([["go.example", 1], ["other.example", 2]]);
const seq = () => {
  let n = 0;
  return () => `rnd${++n}`;
};
const opts = { targetDomainId: 1, keepBackHalves: true, liftUtm: true, random: seq() };

test("reads a Bitly-style CSV: quoted titles with commas, a header with spaces, dates and clicks", () => {
  const r = ok(
    `Title,Short URL,Long URL,Created,Clicks\r\n"Spring, big sale",https://bit.ly/3AbcDe,https://example.com/spring?x=1,2024-03-05T10:00:00+0000,"1,204"\r\nPlain,bit.ly/zzz,https://example.com/z,,\r\n`,
  );
  assert.equal(r.links.length, 2);
  assert.deepEqual(
    { short: r.links[0].short, host: r.links[0].host, backHalf: r.links[0].backHalf, title: r.links[0].title, clicks: r.links[0].clicks, row: r.links[0].row },
    { short: "https://bit.ly/3AbcDe", host: "bit.ly", backHalf: "3AbcDe", title: "Spring, big sale", clicks: 1204, row: 2 },
  );
  assert.equal(r.links[0].createdAt, "2024-03-05T10:00:00.000Z");
  assert.equal(r.links[1].backHalf, "zzz");
  assert.equal(r.links[1].createdAt, null);
  assert.equal(r.hasShortAddresses, true);
});

test("accepts semicolons and tabs, and a byte order mark", () => {
  assert.equal(ok("﻿slug;destination\nabc;https://example.com/a").links[0].destination, "https://example.com/a");
  const tab = ok("short_url\tlong_url\nbit.ly/a\thttps://example.com/a");
  assert.equal(tab.links[0].host, "bit.ly");
});

test("a plain list of addresses has no short addresses", () => {
  const r = ok("https://example.com/a\nhttps://example.com/b\n\nhttps://example.com/c");
  assert.deepEqual(r.links.map((l) => l.destination), ["https://example.com/a", "https://example.com/b", "https://example.com/c"]);
  assert.equal(r.hasShortAddresses, false);
});

test("explains what is missing, and reads nothing from an empty file", () => {
  const noDest = readExport("title,clicks\nx,1");
  assert.ok(!noDest.ok && /long \(destination\) address/.test(noDest.error) && /title, clicks/.test(noDest.error));
  assert.ok(!readExport("   \n").ok);
  assert.ok(!readExport("long_url\n").ok);
  assert.ok(!readExport('long_url\n"https://example.com').ok);
});

test("columns are found by name, unused ones are reported, and a lone ambiguous name asks for a clearer one", () => {
  const r = ok("link,url,notes\nbit.ly/a,https://example.com/a,hi");
  assert.equal(r.links[0].destination, "https://example.com/a");
  assert.equal(r.links[0].short, "bit.ly/a");
  assert.deepEqual(r.ignoredColumns, ["notes"]);
  // "link" on its own could be either address, so it is not guessed
  assert.ok(!readExport("link,notes\nhttps://example.com/a,hi").ok);
});

test("splits short addresses written with or without the scheme", () => {
  assert.deepEqual(splitShortAddress("https://www.Bit.ly/AbC/"), { host: "bit.ly", backHalf: "AbC" });
  assert.deepEqual(splitShortAddress("tinyurl.com/yc5k"), { host: "tinyurl.com", backHalf: "yc5k" });
  assert.equal(splitShortAddress("not a url"), null);
  assert.equal(splitShortAddress("localhost/x"), null);
});

test("keeps a free back-half in lower case, and gives a new one where it cannot be kept", () => {
  const links = ok(
    [
      "short_url,long_url",
      "bit.ly/3AbcDe,https://example.com/1",
      "bit.ly/3ABCDE,https://example.com/2", // differs only by capitals from the one above
      "bit.ly/taken,https://example.com/3",
      "bit.ly/has space,https://example.com/4",
      "bit.ly/admin,https://example.com/5", // reserved
    ].join("\n"),
  ).links;
  const existing = new Map([["1/taken", "https://other.example/"]]);
  const plan = planConversion(links, domains, existing, new Set(), { ...opts, random: seq() });
  assert.deepEqual(plan.create.map((l) => l.slug), ["3abcde", "rnd1", "rnd2", "rnd3", "rnd4"].slice(0, plan.create.length));
  assert.equal(plan.create.length, 5);
  assert.equal(plan.renamed, 4);
  assert.equal(plan.create[0].renamed, false);
  assert.equal(plan.create[0].host, "go.example");
  assert.equal(plan.create[0].from, "bit.ly/3AbcDe");
});

test("make-new mode ignores old back-halves", () => {
  const links = ok("short_url,long_url\nbit.ly/abc,https://example.com/1").links;
  const plan = planConversion(links, domains, new Map(), new Set(), { ...opts, keepBackHalves: false, random: seq() });
  assert.equal(plan.create[0].slug, "rnd1");
  assert.equal(plan.renamed, 0);
  assert.equal(plan.create[0].from, "bit.ly/abc");
});

test("an old address already on your own domain keeps the same address, or is skipped", () => {
  const links = ok(
    [
      "short_url,long_url",
      "other.example/promo,https://example.com/1", // your domain: stays on other.example
      "go.example/gone,https://example.com/2", // exists with another destination
      "go.example/same,https://example.com/3", // exists with the same destination
      "go.example/gal,https://example.com/4", // a gallery has it
      "go.example/bad!,https://example.com/5", // cannot be kept
    ].join("\n"),
  ).links;
  const existing = new Map([
    ["1/gone", "https://elsewhere.example/"],
    ["1/same", "https://example.com/3"],
    ["1/gal", GALLERY_MARKER],
  ]);
  const plan = planConversion(links, domains, existing, new Set(), opts);
  assert.deepEqual(plan.create.map((l) => `${l.host}/${l.slug}`), ["other.example/promo"]);
  assert.equal(plan.alreadyThere, 1);
  assert.equal(plan.skipped.length, 3);
  assert.ok(plan.skipped.some((s) => /different destination/.test(s.reason)));
  assert.ok(plan.skipped.some((s) => /gallery/.test(s.reason)));
});

test("running it again does not duplicate links, even ones that were given random back-halves", () => {
  const links = ok("short_url,long_url\nbit.ly/abc,https://example.com/1\nbit.ly/def,https://example.com/2").links;
  const first = planConversion(links, domains, new Map([["1/abc", "https://example.com/other"]]), new Set(), { ...opts, random: seq() });
  assert.deepEqual(first.create.map((l) => l.slug), ["rnd1", "def"]);
  // what the database would now hold
  const existing = new Map(first.create.map((l) => [`${l.domainId}/${l.slug}`, l.destination]));
  existing.set("1/abc", "https://example.com/other");
  const imports = new Set(first.create.map((l) => `${l.domainId}|${importedFrom(l.notes)}`));
  const second = planConversion(links, domains, existing, imports, { ...opts, random: seq() });
  assert.equal(second.create.length, 0);
  assert.equal(second.alreadyThere, 2);
});

test("skips destinations that are not web addresses, and keeps going", () => {
  const links = ok("long_url\nftp://example.com/x\nhttps://example.com/ok\njavascript:alert(1)").links;
  const plan = planConversion(links, domains, new Map(), new Set(), opts);
  assert.equal(plan.create.length, 1);
  assert.equal(plan.skipped.length, 2);
  assert.ok(plan.skipped.every((s) => /valid http\(s\)/.test(s.reason)));
});

test("utm_ values move into campaign fields; the title and date come across", () => {
  const links = ok("short_url,long_url,title,created\nbit.ly/a,https://example.com/p?utm_source=News&utm_medium=Email&x=1,Hello,2023-01-02").links;
  const plan = planConversion(links, domains, new Map(), new Set(), opts);
  assert.equal(plan.create[0].destination, "https://example.com/p?x=1");
  assert.equal(plan.create[0].utm.utm_source, "news");
  assert.equal(plan.create[0].utm.utm_medium, "email");
  assert.equal(plan.create[0].title, "Hello");
  assert.equal(plan.create[0].createdAt, "2023-01-02T00:00:00.000Z");
  assert.equal(plan.utmLifted, 1);
  const off = planConversion(links, domains, new Map(), new Set(), { ...opts, liftUtm: false });
  assert.match(off.create[0].destination, /utm_source=News/);
});

test("the note records where a link came from, and can be read back", () => {
  assert.equal(importNote("bit.ly/3Abc", 1500), "Imported from bit.ly/3Abc. Click total at import: 1,500.");
  assert.equal(importedFrom(importNote("bit.ly/3Abc", 1500)), "bit.ly/3Abc");
  assert.equal(importedFrom(importNote("bit.ly/3Abc", null)), "bit.ly/3Abc");
  assert.equal(importedFrom(importNote(null, null)), null);
  assert.equal(importedFrom("Imported from Rebrandly (abc). Rebrandly click total at import: 5."), null);
  assert.equal(importedFrom(null), null);
});
