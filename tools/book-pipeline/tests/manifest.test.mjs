// Stage 4 (unit tests, written first) for Unit 3 — manifest builder and completeness check.
import test from "node:test";
import assert from "node:assert/strict";
import { buildBook, canonicalText, imageName } from "../lib/manifest.mjs";
import { verifyBook, coverageReport } from "../lib/verify.mjs";
import { normalise, sha256 } from "../lib/text.mjs";

const source = {
  id: "demo-1866",
  title: "Demo Book",
  author: "A. Writer",
  illustrator: "B. Artist",
  lang: "en",
  year: "1866",
  edition: "Demo Press 1866",
  wikisource: { site: "en.wikisource.org", title: "Demo Book (1866)" },
  licence: { india: "Author died 1898: PD since 1949", us: "Published 1866: PD" },
};
const plan = {
  index: "Demo Book (1866).djvu",
  chapters: [
    { n: 1, title: "Chapter I", source: "Demo Book (1866)/Chapter 1", from: 2, to: 3 },
    { n: 2, title: "Chapter II", source: "Demo Book (1866)/Chapter 2", from: 4, to: 4 },
  ],
};
const pages = [
  { seq: 1, printed: "Cover", kind: "front", chapter: 0, quality: 3, text: "DEMO BOOK", images: [] },
  { seq: 2, printed: "1", kind: "text", chapter: 1, quality: 4, text: "First “page” text.", images: [{ file: "Plate One.png", caption: "Rabbit" }] },
  { seq: 3, printed: "2", kind: "text", chapter: 1, quality: 3, text: "Second page.", images: [] },
  { seq: 4, printed: "", kind: "plate", chapter: 2, quality: 3, text: "", images: [{ file: "Plate Two.jpg", caption: "" }] },
];
const imageInfo = new Map([
  ["Plate One.png", { thumbUrl: "https://upload.example/1.png", descriptionUrl: "https://commons.example/File:Plate_One.png", license: "Public domain", licenseUrl: "", artist: "B. Artist" }],
  ["Plate Two.jpg", { thumbUrl: "https://upload.example/2.jpg", descriptionUrl: "https://commons.example/File:Plate_Two.jpg", license: "CC0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/", artist: "B. Artist" }],
]);

function build() {
  return buildBook({ source, plan, pageCount: 4, pages, imageInfo, scanUrl: "https://example/Index:Demo" });
}

test("imageName is deterministic and keeps the extension", () => {
  assert.equal(imageName(7, 0, "Plate One.PNG"), "img/p0007-1.png");
  assert.equal(imageName(12, 2, "x.jpeg"), "img/p0012-3.jpeg");
  assert.equal(imageName(1, 0, "noext"), "img/p0001-1.jpg");
});

test("canonicalText joins page texts in order, skipping empty pages", () => {
  assert.equal(canonicalText(pages), "DEMO BOOK\n\nFirst “page” text.\n\nSecond page.");
});

test("buildBook writes book.json, chapter files and credits", () => {
  const out = build();
  const { book, chapterFiles, credits, downloads } = out;
  assert.equal(book.id, "demo-1866");
  assert.equal(book.pagination, "original");
  assert.equal(book.edition.pages, 4);
  assert.equal(book.textSha256, sha256(normalise(canonicalText(pages))));
  assert.equal(book.charCount, normalise(canonicalText(pages)).length);
  assert.deepEqual(book.chapters.map((c) => [c.n, c.file, c.firstSeq, c.lastSeq, c.pageCount]), [
    [0, "chapters/00.json", 1, 1, 1],
    [1, "chapters/01.json", 2, 3, 2],
    [2, "chapters/02.json", 4, 4, 1],
  ]);
  assert.equal(book.chapters[0].title, "Front matter");
  assert.equal(book.chapters[1].plate, "img/p0002-1.png");
  assert.equal(book.narration, null);
  assert.deepEqual(Object.keys(chapterFiles), ["chapters/00.json", "chapters/01.json", "chapters/02.json"]);
  const ch1 = chapterFiles["chapters/01.json"];
  assert.equal(ch1.pages[0].images[0].src, "img/p0002-1.png");
  assert.equal(ch1.pages[0].images[0].alt, "Rabbit");
  assert.equal(chapterFiles["chapters/02.json"].pages[0].images[0].alt, "Illustration on page 4");
  assert.deepEqual(downloads, [
    { url: "https://upload.example/1.png", path: "img/p0002-1.png" },
    { url: "https://upload.example/2.jpg", path: "img/p0004-1.jpg" },
  ]);
  assert.equal(credits.text.source, "https://en.wikisource.org/wiki/Demo_Book_(1866)");
  assert.equal(credits.files.length, 2);
  assert.equal(credits.files[1].license, "CC0");
  // repeatable: same input, same output
  assert.deepEqual(JSON.stringify(build()), JSON.stringify(out));
});

test("buildBook refuses an image with no licence information", () => {
  const bad = new Map(imageInfo);
  bad.set("Plate Two.jpg", { thumbUrl: "u", descriptionUrl: "d", license: "", artist: "" });
  assert.throws(
    () => buildBook({ source, plan, pageCount: 4, pages, imageInfo: bad }),
    /no licence for Plate Two.jpg/,
  );
});

test("verifyBook passes a complete book", () => {
  const out = build();
  const files = [
    ...Object.keys(out.chapterFiles),
    "book.json",
    "credits.json",
    "img/p0002-1.png",
    "img/p0004-1.jpg",
  ].map((p) => ({ path: p, bytes: 1000 }));
  const result = verifyBook({ book: out.book, chapters: Object.values(out.chapterFiles), credits: out.credits, files });
  assert.deepEqual(result.errors, []);
  assert.equal(result.stats.pages, 4);
  assert.equal(result.stats.textPages, 3);
  assert.equal(result.stats.plates, 2);
  // chapter 0 has no picture of its own: reported as an image gap, not an error
  assert.deepEqual(result.warnings, [
    "Chapter 0 (Front matter) has no illustration (image gap)",
    "page 1 has no narration yet (and 2 more pages)",
  ]);
});

test("verifyBook catches a skipped page, changed text, missing scan page and unknown files", () => {
  const out = build();
  const chapters = structuredClone(Object.values(out.chapterFiles));
  chapters[1].pages.splice(1, 1); // drop seq 3
  chapters[2].pages[0].kind = "missing";
  chapters[0].pages[0].text = "DEMO BOOK changed";
  const files = [
    { path: "book.json", bytes: 1 },
    { path: "img/p0002-1.png", bytes: 30 * 1024 * 1024 },
    { path: "stray.mp3", bytes: 10 },
  ];
  const { errors } = verifyBook({ book: out.book, chapters, credits: out.credits, files });
  const joined = errors.join("\n");
  assert.match(joined, /page 3 is missing from the book/);
  assert.match(joined, /scan page 4 has no transcription/);
  assert.match(joined, /text checksum differs/);
  assert.match(joined, /stray.mp3 has no credit entry/);
  assert.match(joined, /book folder is 30.0 MB/);
});

test("verifyBook checks a source checksum and narration timings", () => {
  const out = build();
  const chapters = structuredClone(Object.values(out.chapterFiles));
  chapters[1].pages[0].audio = { start: 5, end: 9, conf: 0.95 };
  chapters[1].pages[1].audio = { start: 8, end: 7, conf: 0.5 };
  const files = [{ path: "book.json", bytes: 1 }];
  const { errors, warnings } = verifyBook({
    book: out.book,
    chapters,
    credits: out.credits,
    files,
    sourceSha: "0".repeat(64),
  });
  assert.match(errors.join("\n"), /differs from the fetched source/);
  assert.match(errors.join("\n"), /page 3 audio ends before it starts/);
  assert.match(errors.join("\n"), /page 3 audio starts before page 2 ends/);
  assert.match(warnings.join("\n"), /page 3 narration confidence 0.50/);
  assert.match(warnings.join("\n"), /page 1 has no narration yet/);
});

test("verifyBook flags pages that are not proofread", () => {
  const out = build();
  const chapters = structuredClone(Object.values(out.chapterFiles));
  chapters[1].pages[1].quality = 1;
  const { warnings } = verifyBook({ book: out.book, chapters, credits: out.credits, files: [] });
  assert.match(warnings.join("\n"), /page 3 is not proofread on the source \(quality 1\)/);
});

test("coverageReport is readable markdown", () => {
  const md = coverageReport(out(), { errors: [], warnings: ["w1"], stats: { pages: 4, textPages: 3, plates: 2, words: 6, narratedPages: 0, bytes: 2048 } });
  assert.match(md, /^# Coverage report \(पूर्णता रिपोर्ट\): Demo Book/);
  assert.match(md, /\| Pages \(पन्ने\) \| 4 \|/);
  assert.match(md, /Result \(परिणाम\): \*\*PASS/);
  assert.match(md, /- w1/);
  function out() { return build().book; }
});

test("buildBook defaults: no illustrator, no site, unnamed chapter, reused plate, end matter", () => {
  const src = { id: "x", title: "X Book", author: "Y" };
  const pl = { index: "X.pdf", chapters: [{ n: 1, title: "", from: 1, to: 1 }] };
  const pg = [
    { seq: 1, printed: "1", kind: "text", chapter: 1, quality: 3, text: "Hello", images: [{ file: "P.png", caption: "" }] },
    { seq: 2, printed: "2", kind: "back", chapter: 2, quality: 3, text: "Bye", images: [{ file: "P.png", caption: "again" }] },
  ];
  const info = new Map([["P.png", { thumbUrl: "u", descriptionUrl: "d", license: "PD" }]]);
  const { book, chapterFiles, credits, downloads } = buildBook({ source: src, plan: pl, pageCount: 2, pages: pg, imageInfo: info });
  assert.equal(book.illustrator, "");
  assert.equal(book.lang, "en");
  assert.equal(book.edition.scanUrl, "");
  assert.deepEqual(book.chapters.map((c) => c.title), ["Chapter 1", "End matter"]);
  assert.equal(downloads.length, 1, "same file used twice is downloaded once");
  assert.equal(chapterFiles["chapters/02.json"].pages[0].images[0].src, "img/p0001-1.png");
  assert.equal(credits.text.source, "https://en.wikisource.org/wiki/X_Book");
  assert.equal(credits.files[0].author, "");
  assert.equal(credits.files[0].licenseUrl, "");
  assert.equal(buildBook({ source: src, plan: pl, pageCount: 0, pages: [], imageInfo: new Map() }).book.wordCount, 0);
});

test("verifyBook: duplicate and out-of-range pages, uncredited image, book with narration set", () => {
  const out = build();
  const chapters = structuredClone(Object.values(out.chapterFiles));
  chapters[1].pages.push({ ...chapters[1].pages[0] });
  chapters[2].pages.push({ seq: 9, printed: "", kind: "blank", text: "", images: [{ src: "img/nope.png" }] });
  const book = { ...out.book, narration: { kind: "librivox" } };
  const { errors, stats } = verifyBook({ book, chapters, credits: { files: [] }, files: undefined });
  const j = errors.join("\n");
  assert.match(j, /page 2 appears twice/);
  assert.match(j, /page 9 is outside the scan/);
  assert.match(j, /img\/nope.png has no credit entry/);
  assert.match(j, /page 1 has text but no narration/);
  assert.equal(stats.bytes, 0);
  const empty = verifyBook({ book: { ...out.book, edition: {}, textSha256: sha256("") }, chapters: [], credits: null });
  assert.deepEqual(empty.errors, []);
  assert.equal(empty.stats.words, 0);
  assert.match(coverageReport({ title: "T", textSha256: "s" }, { errors: ["e1"], warnings: [], stats: empty.stats }), /FAIL[\s\S]*- e1/);
});

// Unit 4c (Dec 26): the check must fail when an illustration listed on a page was never
// downloaded, so a half-finished image run can't pass as complete.
test("verifyBook fails when a page's illustration file is missing from the folder", () => {
  const out = build();
  const files = [...Object.keys(out.chapterFiles), "book.json", "credits.json", "img/p0002-1.png"].map((p) => ({
    path: p,
    bytes: 1000,
  }));
  const { errors } = verifyBook({ book: out.book, chapters: Object.values(out.chapterFiles), credits: out.credits, files });
  assert.deepEqual(errors, ["page 4 image img/p0004-1.jpg is not in the book folder (download unfinished)"]);
  // without a file list (unit tests of other checks) the image-file check is skipped
  const skipped = verifyBook({ book: out.book, chapters: Object.values(out.chapterFiles), credits: out.credits });
  assert.deepEqual(skipped.errors, []);
});

// Unit 5a (Dec 26): narrated books — device-voice pages are allowed (a warning), overlap is per recording.
test("verifyBook: narration with device-voice pages and several recordings", () => {
  const out = build();
  const chapters = structuredClone(Object.values(out.chapterFiles));
  const pages = chapters.flatMap((c) => c.pages).filter((p) => p.text).sort((a, b) => a.seq - b.seq);
  pages[0].audio = { rec: "01", start: 0, end: 10, conf: 0.95 };
  pages[1].voice = "device";
  pages[2].audio = { rec: "02", start: 0, end: 5, conf: 0.9 }; // a new recording restarts at 0: no overlap
  const book = { ...out.book, narration: { kind: "librivox", recordings: { "01": "u1", "02": "u2" } } };
  const files = [...Object.keys(out.chapterFiles), "book.json", "credits.json", "img/p0002-1.png", "img/p0004-1.jpg"].map((p) => ({ path: p, bytes: 1 }));
  const r = verifyBook({ book, chapters, credits: out.credits, files });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.some((w) => /1 page read by the device voice/.test(w)));
  assert.equal(r.stats.narratedPages, 2);
  // an unknown recording id, or the same recording going backwards, is an error
  pages[2].audio = { rec: "01", start: 5, end: 8 };
  pages[0].audio.rec = "01";
  const bad = verifyBook({ book: { ...book, narration: { recordings: { "01": "u1" } } }, chapters, credits: out.credits, files });
  assert.match(bad.errors.join("\n"), /starts before page/);
  pages[2].audio = { rec: "09", start: 20, end: 30 };
  const bad2 = verifyBook({ book, chapters, credits: out.credits, files });
  assert.match(bad2.errors.join("\n"), /unknown recording 09/);
});

test("verifyBook: pages timed from their neighbours are one warning, not a low-confidence warning each", () => {
  const out = build();
  const chapters = structuredClone(Object.values(out.chapterFiles));
  const pages = chapters.flatMap((c) => c.pages).filter((p) => p.text).sort((a, b) => a.seq - b.seq);
  pages[0].audio = { rec: "01", start: 0, end: 5, conf: 0.95 };
  pages[1].audio = { rec: "01", start: 5, end: 9, conf: 0.2, fill: true };
  pages[2].audio = { rec: "01", start: 9, end: 12, conf: 0.9 };
  const book = { ...out.book, narration: { recordings: { "01": "u" } } };
  const r = verifyBook({ book, chapters, credits: out.credits });
  assert.deepEqual(r.errors, []);
  assert.ok(r.warnings.includes("1 page timed from the pages around it (the transcript missed its words)"));
  assert.ok(!r.warnings.some((w) => /needs TTS/.test(w)));
});

// Unit C3a (Dec 26): a book's own music bed, fetched from Commons, credited and set in book.json.
test("buildBook: a music bed from Commons is downloaded, credited and set on the book", () => {
  const music = { commons: "Fairytale Waltz (ISRC USUAN1100232).mp3", file: "audio/fairytale-waltz.mp3", title: "Fairytale Waltz", artist: "Kevin MacLeod (incompetech.com)", duckVolume: 0.18 };
  const info = new Map([...imageInfo, ["Fairytale Waltz (ISRC USUAN1100232).mp3", { url: "https://upload.example/w.mp3", thumbUrl: "https://upload.example/speaker.png", descriptionUrl: "https://commons.example/File:Fairytale_Waltz.mp3", license: "CC BY 3.0", licenseUrl: "https://creativecommons.org/licenses/by/3.0/", artist: "Kevin MacLeod" }]]);
  const { book, credits, downloads } = buildBook({ source: { ...source, music }, plan, pageCount: 4, pages, imageInfo: info });
  assert.deepEqual(book.music, { url: "audio/fairytale-waltz.mp3", title: "Fairytale Waltz", artist: "Kevin MacLeod (incompetech.com)", license: "CC BY 3.0", licenseUrl: "https://creativecommons.org/licenses/by/3.0/", source: "https://commons.example/File:Fairytale_Waltz.mp3", loop: true, duckVolume: 0.18 });
  assert.ok(downloads.some((d) => d.path === "audio/fairytale-waltz.mp3" && d.url === "https://upload.example/w.mp3"), "the audio file itself, not its icon");
  const c = credits.files.find((f) => f.path === "audio/fairytale-waltz.mp3");
  assert.equal(c.license, "CC BY 3.0");
  assert.equal(c.author, "Kevin MacLeod (incompetech.com)");
});

test("buildBook: a music bed that is missing on Commons or not free to reuse stops the build", () => {
  const music = { commons: "Song.mp3", file: "audio/song.mp3", title: "Song" };
  assert.throws(() => buildBook({ source: { ...source, music }, plan, pageCount: 4, pages, imageInfo }), /no licence for music Song.mp3/);
  for (const lic of ["CC BY-SA 4.0", "CC BY-NC 3.0", "CC BY-ND 4.0"]) {
    const info = new Map([...imageInfo, ["Song.mp3", { url: "u", descriptionUrl: "d", license: lic }]]);
    assert.throws(() => buildBook({ source: { ...source, music }, plan, pageCount: 4, pages, imageInfo: info }), /not public domain, CC0 or CC BY/);
  }
});

test("buildBook: a work kept on one page is one chapter named after the book", () => {
  const one = { index: plan.index, chapters: [{ n: 1, title: "Opening pages", source: "Demo Book (1866)", from: 2, to: 4 }] };
  const pg = pages.map((p) => ({ ...p, chapter: p.seq === 1 ? 0 : 1 }));
  const { book } = buildBook({ source, plan: one, pageCount: 4, pages: pg, imageInfo });
  assert.deepEqual(book.chapters.map((c) => c.title), ["Front matter", "Demo Book"]);
});
