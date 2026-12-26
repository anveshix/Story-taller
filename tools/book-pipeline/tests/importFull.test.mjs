// Stage 4 (tests first) — Unit C8: a classic kept as a Project Gutenberg text (no scan exists of its
// free translation) moves into the book folder format, so it can be checked and narrated like the rest.
import test from "node:test";
import assert from "node:assert/strict";
import { importFullBook, licenceOf, chapterTitle } from "../lib/importFull.mjs";
import { verifyBook } from "../lib/verify.mjs";

const source = { id: "demo-1922", title: "Demo", author: "H. Writer", lang: "en", year: "1922", edition: "Project Gutenberg #1 (translation by A and B)", from: { fullJson: "x.json", gutenberg: "https://www.gutenberg.org/ebooks/1" }, licence: { india: "PD", us: "PD" } };
const full = {
  music: { url: "./books/demo-1922/audio/m.mp3", attribution: "Song — Kevin MacLeod (incompetech.com) · CC BY 3.0 · Wikimedia Commons", sourceUrl: "https://commons.wikimedia.org/wiki/File:Song.mp3", license: "CC BY 3.0", duckVolume: 0.18, loop: true },
  chapters: [
    { chapterNumber: 1, chapterTitle: "THE SON", illustration: { url: "./books/demo-1922/img/a.jpg", sourceUrl: "https://commons.wikimedia.org/wiki/File:A.jpg", alt: "A river", attribution: "Aliva Sahoo · CC BY-SA 4.0 · Wikimedia Commons" },
      pages: [{ isChapterStart: true, paragraphs: ["One.", "Two."] }, { paragraphs: ["Three."], illustration: { url: "./books/demo-1922/img/b.jpg", alt: "B", attribution: "Original illustration for Echoes in Ink" } }] },
    { chapterNumber: 2, chapterTitle: "OM", illustration: null, pages: [{ isChapterStart: true, paragraphs: ["Four."] }] },
  ],
};

test("importFullBook: one book page per reader page, in order, with its pictures and music", () => {
  const { book, chapterFiles, credits } = importFullBook({ source, full });
  assert.equal(book.edition.pages, 3);
  assert.equal(book.chapters.length, 2);
  assert.deepEqual(book.chapters.map((c) => [c.n, c.title, c.firstSeq, c.lastSeq, c.plate]), [[1, "The Son", 1, 2, "img/a.jpg"], [2, "Om", 3, 3, null]]);
  const p = chapterFiles["chapters/01.json"].pages;
  assert.deepEqual(p.map((x) => [x.seq, x.text, x.images.map((i) => i.src)]), [[1, "One.\n\nTwo.", ["img/a.jpg"]], [2, "Three.", ["img/b.jpg"]]]);
  assert.equal(book.music.url, "audio/m.mp3");
  assert.equal(book.music.title, "Song");
  assert.deepEqual(credits.files.map((f) => [f.path, f.license]), [["img/a.jpg", "CC BY-SA 4.0"], ["img/b.jpg", "Original work"], ["audio/m.mp3", "CC BY 3.0"]]);
  assert.equal(credits.text.source, "https://www.gutenberg.org/ebooks/1");
  const r = verifyBook({ book, chapters: Object.values(chapterFiles), credits });
  assert.deepEqual(r.errors, []);
});

test("importFullBook: a picture outside the book's own folder stops the import", () => {
  const bad = structuredClone(full);
  bad.chapters[1].pages[0].illustration = { url: "https://upload.wikimedia.org/x.jpg" };
  assert.throws(() => importFullBook({ source, full: bad }), /not in public\/books\/demo-1922\//);
});

test("licenceOf reads the licence out of an attribution line", () => {
  assert.equal(licenceOf("Aliva Sahoo · CC BY-SA 4.0 · Wikimedia Commons"), "CC BY-SA 4.0");
  assert.equal(licenceOf("Mayall & Newman Ltd, c. 1895 · Public domain · Wikimedia Commons"), "Public domain");
  assert.equal(licenceOf("Original drawing for Echoes in Ink, 2026 · © PP Creations - Paras Pranav"), "Original work");
  assert.equal(licenceOf(""), "Original work");
});

test("chapterTitle drops the chapter number and keeps small words small", () => {
  assert.equal(chapterTitle("CHAPTER I · THE SON OF THE BRAHMAN"), "The Son of the Brahman");
  assert.equal(chapterTitle("OM"), "Om");
});

test("runImport writes the book folder, keeps existing files and passes the check", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { runImport } = await import("../lib/pipeline.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "imp-"));
  const out = path.join(root, "public/books/demo-1922");
  fs.mkdirSync(path.join(out, "img"), { recursive: true });
  fs.mkdirSync(path.join(out, "audio"));
  for (const f of ["img/a.jpg", "img/b.jpg", "audio/m.mp3"]) fs.writeFileSync(path.join(out, f), "x");
  const jsonPath = path.join(root, "full.json");
  fs.writeFileSync(jsonPath, JSON.stringify(full));
  const r = runImport({ source: { ...source, from: { ...source.from, fullJson: jsonPath } }, outDir: out });
  assert.deepEqual(r.errors, []);
  assert.ok(fs.existsSync(path.join(out, "book.json")));
  assert.ok(fs.existsSync(path.join(out, "img/a.jpg")));
  assert.ok(fs.readFileSync(path.join(out, "coverage-report.md"), "utf8").includes("PASS"));
});
