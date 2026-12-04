import assert from "node:assert/strict";
import { test } from "node:test";
import { carryPath } from "../src/lib/carryPath.ts";

test("the path moves to the same path on the target's site", () => {
  assert.equal(carryPath("https://new.example", "/this-is-a-blog-post", ""), "https://new.example/this-is-a-blog-post");
  // The form stores https://new.example as https://new.example/
  assert.equal(carryPath("https://new.example/", "/this-is-a-blog-post", ""), "https://new.example/this-is-a-blog-post");
});

test("deeper paths, case and encoded characters are kept as they came", () => {
  assert.equal(carryPath("https://new.example/", "/2020/05/Old-Post", ""), "https://new.example/2020/05/Old-Post");
  assert.equal(carryPath("https://new.example/", "/caf%C3%A9-notes", ""), "https://new.example/caf%C3%A9-notes");
});

test("a path in the target becomes a prefix", () => {
  assert.equal(carryPath("https://new.example/blog", "/post", ""), "https://new.example/blog/post");
  assert.equal(carryPath("https://new.example/blog/", "/post", ""), "https://new.example/blog/post");
});

test("the visitor's query string comes along, and wins over the same name in the target", () => {
  assert.equal(carryPath("https://new.example/", "/post", "?utm_source=mail"), "https://new.example/post?utm_source=mail");
  assert.equal(carryPath("https://new.example/?ref=old", "/post", "?utm_source=mail"), "https://new.example/post?ref=old&utm_source=mail");
  assert.equal(carryPath("https://new.example/?a=1", "/post", "?a=2"), "https://new.example/post?a=2");
});

test("a crafted path cannot change which site the visitor is sent to", () => {
  for (const evil of ["//evil.example/x", "/\\evil.example/x", "/@evil.example", "///evil.example", "/..//evil.example"]) {
    const to = carryPath("https://new.example/", evil, "");
    assert.ok(to === null || new URL(to).origin === "https://new.example", `${evil} went to ${to}`);
  }
});

test("a target that is not a web address is refused", () => {
  assert.equal(carryPath("javascript:alert(1)", "/x", ""), null);
  assert.equal(carryPath("not a url", "/x", ""), null);
});

test("last part only: a dated old address keeps just its slug, in front of the target's own path", () => {
  const opts = { lastPartOnly: true };
  assert.equal(carryPath("https://new.example/blog", "/2015/12/an-old-post", "", opts), "https://new.example/blog/an-old-post");
  assert.equal(carryPath("https://new.example/blog/", "/post", "?fbclid=abc", opts), "https://new.example/blog/post?fbclid=abc");
  assert.equal(carryPath("https://new.example/", "/a/b/c/Slug", "", opts), "https://new.example/Slug");
  assert.equal(carryPath("https://new.example/blog", "/", "", opts), "https://new.example/blog/");
});
