// Stage 4 (unit tests, written first) for Unit 4b — loading full public-domain books into the reader.
import test from "node:test";
import assert from "node:assert/strict";
import {
  LIBRARY_BOOKS,
  libraryShelfBooks,
  pageToStorybookPage,
  bookToStorybook,
  loadLibraryBook,
} from "../src/utils/bookLoader.ts";

const meta = {
  id: "demo",
  title: "Demo Book",
  author: "A. Writer",
  illustrator: "B. Artist",
  lang: "en",
  year: "1866",
  edition: { label: "Demo Press", scan: "Demo.djvu", pages: 4 },
  chapters: [
    { n: 0, title: "Front matter", file: "chapters/00.json", firstSeq: 1, lastSeq: 1, pageCount: 1, plate: null },
    { n: 1, title: "Chapter I. Down", file: "chapters/01.json", firstSeq: 2, lastSeq: 4, pageCount: 3, plate: "img/p0002-1.png" },
  ],
};
const chapters = [
  { chapter: 0, title: "Front matter", pages: [{ seq: 1, printed: "Cover", kind: "blank", text: "", images: [] }] },
  {
    chapter: 1,
    title: "Chapter I. Down",
    pages: [
      { seq: 2, printed: "1", kind: "text", text: "CHAPTER I.\n\nAlice was tired.\n\n\"Oh dear!\"", images: [{ src: "img/p0002-1.png", alt: "Rabbit", caption: "Rabbit" }] },
      { seq: 3, printed: "2", kind: "text", text: "Down, down, down.", images: [] },
      { seq: 4, printed: "", kind: "plate", text: "", images: [{ src: "img/p0004-1.jpg", alt: "Illustration on page 4", caption: "" }] },
    ],
  },
];

test("LIBRARY_BOOKS lists Alice with its real page count", () => {
  const alice = LIBRARY_BOOKS.find((b) => b.id === "alice-1866");
  assert.ok(alice);
  assert.equal(alice.pages, 228);
  assert.equal(alice.author, "Lewis Carroll");
});

test("libraryShelfBooks makes classic shelf entries that point at the library", () => {
  const shelf = libraryShelfBooks();
  assert.equal(shelf.length, LIBRARY_BOOKS.length);
  const a = shelf.find((b) => b.libraryBookId === "alice-1866");
  assert.equal(a.id, "library-alice-1866");
  assert.equal(a.category, "classic");
  assert.equal(a.pages, 228);
  assert.match(a.evidence, /228 pages · complete edition/);
});

test("pageToStorybookPage keeps the original page label, text and plates", () => {
  const p = pageToStorybookPage(chapters[1].pages[0], meta.chapters[1], "./books/demo/", "img/p0002-1.png");
  assert.equal(p.pageNumber, 2);
  assert.equal(p.folioLabel, "PAGE 1");
  assert.equal(p.chapterTitle, "Chapter I. Down");
  assert.equal(p.narrativeText, chapters[1].pages[0].text);
  assert.equal(p.imageUrl, "./books/demo/img/p0002-1.png");
  assert.equal(p.plates[0].title, "Rabbit");
  // one narrator line per paragraph, for read-along highlight
  assert.deepEqual(p.dialogueLines.map((l) => l.text), ["CHAPTER I.", "Alice was tired.", "\"Oh dear!\""]);
  assert.ok(p.dialogueLines.every((l) => l.speaker === "narrator" && l.isDialogue === false));
});

test("pageToStorybookPage on blank and plate pages", () => {
  const blank = pageToStorybookPage(chapters[0].pages[0], meta.chapters[0], "./b/", null);
  assert.equal(blank.folioLabel, "PAGE Cover");
  assert.equal(blank.narrativeText, "");
  assert.deepEqual(blank.dialogueLines, []);
  assert.equal(blank.imageUrl, undefined);
  assert.equal(blank.imageCaption, "Blank page in the original edition");
  const plate = pageToStorybookPage(chapters[1].pages[2], meta.chapters[1], "./b/", "img/p0002-1.png");
  assert.equal(plate.folioLabel, "PLATE");
  assert.equal(plate.imageUrl, "./b/img/p0004-1.jpg");
  // a text page without its own picture borrows the chapter plate
  const borrowed = pageToStorybookPage(chapters[1].pages[1], meta.chapters[1], "./b/", "img/p0002-1.png");
  assert.equal(borrowed.imageUrl, "./b/img/p0002-1.png");
  assert.equal(borrowed.plates, undefined);
});

test("bookToStorybook keeps every page in order", () => {
  const sb = bookToStorybook(meta, chapters, "./books/demo/");
  assert.equal(sb.id, "library-demo");
  assert.equal(sb.pages.length, 4);
  assert.deepEqual(sb.pages.map((p) => p.pageNumber), [1, 2, 3, 4]);
  assert.equal(sb.sourceType, "classic-adaptation");
  assert.equal(sb.masterAudioUrl, undefined, "no master audio yet: the reader uses the browser voice");
  assert.equal(sb.characters[0].id, "narrator");
  assert.equal(sb.coverImageUrl, "./books/demo/img/p0002-1.png");
  assert.match(sb.bookHeaderLeft, /DEMO BOOK/);
});

test("loadLibraryBook fetches book.json and every chapter, and reports failures", async () => {
  const seen = [];
  const files = { "./books/demo/book.json": meta, "./books/demo/chapters/00.json": chapters[0], "./books/demo/chapters/01.json": chapters[1] };
  const fetchImpl = async (url) => {
    seen.push(url);
    return files[url] ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 };
  };
  const sb = await loadLibraryBook("demo", { fetchImpl, base: "./" });
  assert.equal(sb.pages.length, 4);
  assert.deepEqual(seen, ["./books/demo/book.json", "./books/demo/chapters/00.json", "./books/demo/chapters/01.json"]);
  await assert.rejects(loadLibraryBook("nope", { fetchImpl, base: "./" }), /Could not load .*nope\/book.json \(404\)/);
  await assert.rejects(loadLibraryBook("../evil", { fetchImpl }), /Unknown book id/);
});

// Unit C3a (Dec 26): a complete book plays its own music bed, credited on screen.
test("bookToStorybook: the book's music bed plays and is credited", async () => {
  const { bookToStorybook } = await import("../src/utils/bookLoader.ts");
  const meta = {
    id: "demo", title: "Demo", author: "A", year: "1866",
    edition: { label: "Demo Press", scan: "D.djvu", pages: 1 },
    chapters: [{ n: 1, title: "Ch", file: "chapters/01.json", firstSeq: 1, lastSeq: 1, pageCount: 1, plate: null }],
    music: { url: "audio/w.mp3", title: "Fairytale Waltz", artist: "Kevin MacLeod (incompetech.com)", license: "CC BY 3.0", loop: true, duckVolume: 0.18 },
  };
  const s = bookToStorybook(meta, [{ chapter: 1, title: "Ch", pages: [{ seq: 1, printed: "1", kind: "text", text: "x", images: [] }] }], "./books/demo/");
  assert.equal(s.backgroundMusicUrl, "./books/demo/audio/w.mp3");
  assert.equal(s.musicAttribution, "Fairytale Waltz — Kevin MacLeod (incompetech.com) · CC BY 3.0 · Wikimedia Commons");
  assert.equal(s.musicDuckVolume, 0.18);
  assert.equal(s.modelsUsed.composer, "Fairytale Waltz — Kevin MacLeod (incompetech.com)");
  const quiet = bookToStorybook({ ...meta, music: null }, [{ chapter: 1, title: "Ch", pages: [] }], "./b/");
  assert.equal(quiet.backgroundMusicUrl, undefined);
});
