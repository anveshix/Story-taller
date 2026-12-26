// Stage 4 (tests first) — fix R1: complete books in public/books are on the shelf and open page by page.
// A Dec 20 commit replaced App.tsx and dropped this link; these tests keep it in place.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { initialShelfBooks, openShelfBook } from "../src/utils/libraryShelf.ts";
import { ALL_CLASSIC_STORYBOOKS } from "../src/data/presets.ts";

test("the shelf lists the complete Alice (1866) beside the classics", () => {
  const shelf = initialShelfBooks(ALL_CLASSIC_STORYBOOKS);
  const alice = shelf.find((b) => b.libraryBookId === "alice-1866");
  assert.ok(alice, "complete Alice is on the shelf");
  // Unit C9: the classic Alice opens the complete edition, and there is only one Alice
  assert.equal(alice.classicBookId, "03_alice_in_wonderland");
  assert.equal(shelf.filter((b) => /Alice/.test(b.title)).length, 1);
  for (const [classic, lib] of [["06_the_prophet", "the-prophet-1926"], ["07_siddhartha", "siddhartha-1922"]]) {
    assert.equal(shelf.find((b) => b.classicBookId === classic)?.libraryBookId, lib);
  }
  assert.ok(shelf.length > 1);
  assert.equal(new Set(shelf.map((b) => b.id)).size, shelf.length, "ids are unique");
});

test("opening a complete book loads it from public/books; other books resolve as before", async () => {
  const loaded = { id: "lib-alice", title: "Alice", pages: [] };
  let asked = null;
  const load = async (id) => { asked = id; return loaded; };
  const shelf = initialShelfBooks(ALL_CLASSIC_STORYBOOKS);
  const alice = shelf.find((b) => b.libraryBookId === "alice-1866");
  const r1 = await openShelfBook(alice, ALL_CLASSIC_STORYBOOKS, load);
  assert.equal(asked, "alice-1866");
  assert.equal(r1.storybook, loaded);
  assert.equal(r1.titleCard, false);
  const classic = shelf.find((b) => b.category === "classic" && b.classicBookId && !b.libraryBookId);
  asked = null;
  const r2 = await openShelfBook(classic, ALL_CLASSIC_STORYBOOKS, load);
  assert.equal(asked, null, "classics don't use the library loader");
  assert.equal(r2.storybook.id, classic.classicBookId);
  assert.equal(r2.titleCard, true);
});

test("App uses the shelf helpers, so the link can't be dropped again unnoticed", () => {
  const src = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(src, /initialShelfBooks\(ALL_CLASSIC_STORYBOOKS\)/);
  assert.match(src, /openShelfBook\(/);
});

test("a returning reader's saved shelf still gets the complete Alice", async () => {
  const { sanitizeShelfBooksFromStorage } = await import("../src/data/bookshelf.ts");
  const initial = initialShelfBooks(ALL_CLASSIC_STORYBOOKS);
  const oldOrder = initial.filter((b) => !b.libraryBookId).map((b) => b.id);
  const shelf = sanitizeShelfBooksFromStorage(initial, { order: oldOrder, overrides: {}, customBooks: [] });
  assert.ok(shelf.some((b) => b.libraryBookId === "alice-1866"));
});
