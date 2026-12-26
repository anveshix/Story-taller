// Stage 4 — Units C3, C4, C8, C9: every complete edition on the shelf has all its pages, its
// pictures stored in the app, its own music bed and a human reading, and the shelf opens it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { LIBRARY_BOOKS } from "../src/utils/bookLoader.ts";
import { initialShelfBooks } from "../src/utils/libraryShelf.ts";
import { ALL_CLASSIC_STORYBOOKS } from "../src/data/presets.ts";

const dir = (id) => path.resolve("public/books", id);
const read = (id, f) => JSON.parse(fs.readFileSync(path.join(dir(id), f), "utf8"));

const EXPECT = {
  "alice-1866": { pages: 228, reader: "Peter Yearsley", minTimed: 0.8 },
  "the-prophet-1926": { pages: 132, reader: "Mark F. Smith", minTimed: 0.85 },
  "siddhartha-1922": { pages: 386, reader: "Adrian Praetzellis", minTimed: 0.95 },
  "hound-1902": { pages: 408, reader: "Laurie Anne Walden", minTimed: 0.9 },
};

for (const b of LIBRARY_BOOKS) {
  test(`${b.title}: every page, its pictures, its music and its reading`, () => {
    const want = EXPECT[b.id];
    assert.ok(want, `${b.id} needs an entry in EXPECT`);
    const book = read(b.id, "book.json");
    const pages = book.chapters.flatMap((c) => read(b.id, c.file).pages);
    assert.equal(book.edition.pages, want.pages);
    assert.equal(pages.length, want.pages);
    assert.equal(b.pages, want.pages, "the shelf shows the real page count");
    const images = pages.flatMap((p) => p.images.map((i) => i.src));
    assert.ok(images.length > 0);
    for (const src of images) assert.ok(fs.existsSync(path.join(dir(b.id), src)), `${src} is stored in the app`);
    assert.ok(book.music?.url, "has its own music bed");
    assert.ok(fs.existsSync(path.join(dir(b.id), book.music.url)));
    const text = pages.filter((p) => p.text);
    if (want.minTimed) {
      assert.equal(book.narration?.reader, want.reader);
      const timed = text.filter((p) => p.audio).length;
      assert.ok(timed / text.length >= want.minTimed, `${timed} of ${text.length} pages follow the reading`);
      for (const p of text) assert.ok(p.audio || p.voice === "device", `page ${p.seq} has a reading or the device voice`);
    }
  });
}

test("each complete edition is opened by its classic on the shelf, once", () => {
  const shelf = initialShelfBooks(ALL_CLASSIC_STORYBOOKS);
  for (const b of LIBRARY_BOOKS) {
    const entries = shelf.filter((s) => s.libraryBookId === b.id);
    assert.equal(entries.length, 1, b.id);
    if (b.classicId) assert.equal(entries[0].classicBookId, b.classicId);
  }
});

test("no two books on the shelf share a music bed", () => {
  const seen = new Map();
  for (const b of LIBRARY_BOOKS) {
    const m = read(b.id, "book.json").music?.title;
    assert.ok(!seen.has(m), `${b.id} and ${seen.get(m)} both use ${m}`);
    seen.set(m, b.id);
  }
});
