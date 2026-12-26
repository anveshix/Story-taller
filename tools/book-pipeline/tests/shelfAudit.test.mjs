// Stage 4 (tests first) — Unit C1: shelf-wide completeness check (पूर्णता जाँच).
import test from "node:test";
import assert from "node:assert/strict";
import { auditLibraryBook, auditClassic, mediaUrls, shelfReport } from "../lib/shelfAudit.mjs";

const has = (...paths) => (p) => paths.includes(p);

test("mediaUrls: collects url values that point to media, not source pages", () => {
  const urls = mediaUrls({ a: { url: "./x.jpg", sourceUrl: "https://commons.wikimedia.org/wiki/File:x.jpg" }, b: [{ url: "https://upload.wikimedia.org/y.png" }, { imageUrl: "./z.png" }], c: { url: "https://example.org/page" } });
  assert.deepEqual(urls, ["./x.jpg", "https://upload.wikimedia.org/y.png", "./z.png"]);
});

const meta = {
  id: "demo", title: "Demo", edition: { pages: 3 },
  chapters: [
    { n: 1, file: "chapters/01.json", pageCount: 2, plate: "img/a.jpg" },
    { n: 2, file: "chapters/02.json", pageCount: 1, plate: null },
  ],
};
const chapters = [
  { chapter: 1, pages: [{ seq: 1, kind: "text", text: "a", images: [{ file: "img/a.jpg" }], audio: { rec: "01", start: 0, end: 1 } }, { seq: 2, kind: "text", text: "b", images: [], audio: { rec: "01", start: 1, end: 2 } }] },
  { chapter: 2, pages: [{ seq: 3, kind: "text", text: "c", images: [], voice: "device" }] },
];

test("auditLibraryBook: lists no music, and counts the device-voice pages without calling them a gap", () => {
  // A chapter without a picture is fine here: the scan shows every picture the edition has.
  const r = auditLibraryBook({ meta, chapters, exists: has("books/demo/img/a.jpg") });
  assert.equal(r.id, "demo");
  assert.equal(r.pages.ok, true);
  assert.deepEqual(r.gaps, ["music: no music bed"]);
  assert.equal(r.narration.timed, 2);
  assert.equal(r.narration.device, 1);
});

test("auditLibraryBook: complete when every chapter has a picture, music is set and narration covers the pages", () => {
  const m = { ...meta, chapters: [meta.chapters[0], { ...meta.chapters[1], plate: "img/b.jpg" }], music: { url: "audio/m.mp3" }, narration: { recordings: { "01": "u" } } };
  const r = auditLibraryBook({ meta: m, chapters, exists: has("books/demo/img/a.jpg", "books/demo/img/b.jpg", "books/demo/audio/m.mp3") });
  assert.deepEqual(r.gaps, []);
  // missing files and a missing chapter file are gaps
  const r2 = auditLibraryBook({ meta: m, chapters: chapters.slice(0, 1), exists: has() });
  assert.ok(r2.gaps.includes("pages: 1 of 3 pages missing"));
  assert.ok(r2.gaps.includes("images: 2 files missing"));
  assert.ok(r2.gaps.includes("music: file missing"));
  // no picture at all, and no narration
  const bare = { ...meta, chapters: meta.chapters.map((c) => ({ ...c, plate: null })) };
  const plain = chapters.map((c) => ({ ...c, pages: c.pages.map(({ audio, ...p }) => ({ ...p, images: [] })) }));
  assert.deepEqual(auditLibraryBook({ meta: bare, chapters: plain, exists: has() }).gaps, ["images: no pictures", "music: no music bed", "narration: device voice only"]);
});

const story = { id: "07_demo", title: "Demo", backgroundMusicUrl: "./books/demo/audio/m.mp3", coverImageUrl: "./books/demo/img/cover.jpg", pages: [] };
const full = { totalChapters: 2, chapters: [
  { chapterNumber: 1, illustration: { url: "https://thumb.wikimedia.org/wikipedia/commons/thumb/a.png/1280px-a.png" }, pages: [{ paragraphs: ["x"] }] },
  { chapterNumber: 2, illustration: null, pages: [{ paragraphs: ["y"], illustration: { url: "https://upload.wikimedia.org/b.png" } }] },
] };

test("auditClassic: broken host, a picture not stored in the app, missing files, shared music and device voice are all gaps", () => {
  const r = auditClassic({ storybook: story, full, exists: has(), musicUsers: { "./books/demo/audio/m.mp3": ["07_demo", "02_other"] } });
  assert.deepEqual(r.gaps, [
    "images: 1 link to thumb.wikimedia.org, which doesn't serve images",
    "images: 1 picture linked from another site, not stored in the app",
    "images: 1 file missing",
    "music: file missing",
    "music: shared with 02_other",
    "narration: device voice only",
  ]);
});

test("auditClassic: a missing full book file is a pages gap", () => {
  const r = auditClassic({ storybook: { ...story, backgroundMusicUrl: undefined, coverImageUrl: undefined }, full: null, exists: has() });
  assert.deepEqual(r.gaps, ["pages: full book file missing", "images: no pictures", "music: no music bed", "narration: device voice only"]);
  const r2 = auditClassic({ storybook: { ...story, coverImageUrl: undefined }, full: { ...full, totalChapters: 3 }, exists: has("books/demo/audio/m.mp3") });
  assert.ok(r2.gaps.includes("pages: 2 of 3 chapters"));
});

test("shelfReport: a table with one row a book and the gaps under it", () => {
  const md = shelfReport([
    { id: "a", title: "A", gaps: [] },
    { id: "b", title: "B", gaps: ["music: no music bed"] },
  ]);
  assert.match(md, /\| A \| ✓ complete \|/);
  assert.match(md, /\| B \| 1 gap \|/);
  assert.match(md, /- music: no music bed/);
});
