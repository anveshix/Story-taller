// Stage 4 (tests first) — Unit 5a: page timings from a recording's word timings.
import test from "node:test";
import assert from "node:assert/strict";
import { tokens, transcriptTokens, alignTokens, pageTimings, applyNarration, MIN_CONF } from "../lib/narration.mjs";

test("tokens: lower case, no punctuation or accents, curly quotes and dashes split words", () => {
  assert.deepEqual(tokens("“Curiouser—and curiouser!” cried Alice; café don’t"), [
    "curiouser", "and", "curiouser", "cried", "alice", "cafe", "don", "t",
  ]);
  assert.deepEqual(tokens(""), []);
  assert.deepEqual(tokens(undefined), []);
});

test("transcriptTokens: one Whisper word can become two tokens sharing its time", () => {
  const t = transcriptTokens([
    { w: " Don't", s: 1, e: 1.4 },
    { w: " go!", s: 1.5, e: 1.8 },
    { w: " --", s: 1.9, e: 2.0 },
  ]);
  assert.deepEqual(t.map((x) => [x.t, x.s, x.e]), [["don", 1, 1.4], ["t", 1, 1.4], ["go", 1.5, 1.8]]);
});

test("alignTokens: longest common sequence, robust to an intro and a skipped word", () => {
  const book = ["down", "the", "rabbit", "hole", "alice", "was"];
  const heard = ["this", "is", "a", "librivox", "recording", "down", "the", "rabbit", "alice", "was"];
  assert.deepEqual(alignTokens(book, heard), [5, 6, 7, -1, 8, 9]);
  assert.deepEqual(alignTokens([], heard), []);
  assert.deepEqual(alignTokens(book, []), [-1, -1, -1, -1, -1, -1]);
});

const words = (text, t0 = 0, step = 0.5) =>
  text.split(" ").map((w, i) => ({ w: " " + w, s: t0 + i * step, e: t0 + i * step + 0.4 }));

test("pageTimings: each page gets start, end and confidence; weak pages go to the device voice", () => {
  const pages = [
    { seq: 1, kind: "text", text: "Contents page that nobody reads aloud here" },
    { seq: 2, kind: "plate", text: "" },
    { seq: 3, kind: "text", text: "Alice was beginning to get very tired" },
    { seq: 4, kind: "text", text: "of sitting by her sister on the bank" },
  ];
  const heard = words("This is a LibriVox recording Alice was beginning to get very tired of sitting by her sister on the bank");
  const out = pageTimings(pages, heard, "01");
  assert.equal(out.get(1).voice, "device");
  assert.equal(out.has(2), false);
  const p3 = out.get(3);
  assert.equal(p3.audio.rec, "01");
  assert.equal(p3.audio.start, 2.5);
  assert.equal(p3.audio.conf, 1);
  const p4 = out.get(4);
  assert.ok(p4.audio.start >= p3.audio.end, "pages never overlap");
  assert.equal(p4.audio.end, 9.9);
  assert.ok(MIN_CONF >= 0.8);
});

test("pageTimings: a page whose words land inside the previous page's time is pushed after it, or dropped", () => {
  const pages = [
    { seq: 1, kind: "text", text: "one two three" },
    { seq: 2, kind: "text", text: "three" },
  ];
  // the single word of page 2 can only match the time of page 1's last word -> no room left
  const heard = [{ w: "one", s: 0, e: 0.4 }, { w: "two", s: 0.5, e: 0.9 }, { w: "three", s: 1, e: 1.4 }, { w: "three", s: 1.2, e: 1.3 }];
  const out = pageTimings(pages, heard, "01");
  assert.equal(out.get(1).audio.end, 1.4);
  assert.equal(out.get(2).voice, "device");
});

test("applyNarration: writes page audio and the book's narration block; other recordings' pages untouched", () => {
  const book = { id: "b", chapters: [] };
  const chapters = [
    { chapter: 1, pages: [{ seq: 1, kind: "text", text: "a b c d e" }, { seq: 2, kind: "blank", text: "" }] },
    { chapter: 2, pages: [{ seq: 3, kind: "text", text: "f g h i j" }] },
  ];
  const narration = {
    kind: "librivox", reader: "R", project: "https://librivox.org/900",
    recordings: [{ id: "01", url: "https://a/01.mp3", chapters: [1] }, { id: "02", url: "https://a/02.mp3", chapters: [2] }],
  };
  const transcripts = { "01": words("a b c d e"), "02": null };
  const res = applyNarration({ book, chapters, narration, transcripts });
  assert.deepEqual(res.missing, ["02"]);
  assert.equal(book.narration.recordings["01"], "https://a/01.mp3");
  assert.equal(book.narration.reader, "R");
  assert.equal(chapters[0].pages[0].audio.rec, "01");
  assert.equal(chapters[0].pages[1].audio, undefined);
  assert.equal(chapters[1].pages[0].audio, undefined);
  assert.equal(chapters[1].pages[0].voice, "device", "a recording not yet transcribed falls back to the device voice");
  assert.equal(res.narrated, 1);
});

test("applyNarration: text pages no recording covers (front and end matter) get the device voice", () => {
  const book = { id: "b", chapters: [] };
  const chapters = [
    { chapter: 0, pages: [{ seq: 1, kind: "front", text: "Title" }, { seq: 2, kind: "blank", text: "" }] },
    { chapter: 1, pages: [{ seq: 3, kind: "text", text: "a b c" }] },
  ];
  const narration = { kind: "librivox", reader: "R", project: "p", recordings: [{ id: "01", url: "u", chapters: [1] }] };
  applyNarration({ book, chapters, narration, transcripts: { "01": words("a b c") } });
  assert.equal(chapters[0].pages[0].voice, "device");
  assert.equal(chapters[0].pages[1].voice, undefined);
  assert.equal(chapters[1].pages[0].audio.rec, "01");
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runNarrate } from "../lib/pipeline.mjs";

test("runNarrate: reads cached transcripts, writes book and chapter files, verifies", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "narr-"));
  const out = path.join(dir, "book");
  const cache = path.join(dir, "cache");
  fs.mkdirSync(path.join(out, "chapters"), { recursive: true });
  fs.mkdirSync(cache);
  const ch = { chapter: 1, title: "C", pages: [{ seq: 1, printed: "1", kind: "text", text: "a b c", images: [] }] };
  fs.writeFileSync(path.join(out, "chapters/01.json"), JSON.stringify(ch));
  fs.writeFileSync(path.join(out, "credits.json"), JSON.stringify({ files: [] }));
  const book = { id: "t", title: "T", edition: { pages: 1 }, chapters: [{ n: 1, file: "chapters/01.json" }], textSha256: "x" };
  fs.writeFileSync(path.join(out, "book.json"), JSON.stringify(book));
  fs.writeFileSync(path.join(cache, "words-01.json"), JSON.stringify(words("a b c")));
  const source = { narration: { kind: "librivox", reader: "R", project: "p", recordings: [{ id: "01", url: "https://u/1.mp3", chapters: [1] }, { id: "02", url: "https://u/2.mp3", chapters: [] }] } };
  const res = runNarrate({ source, outDir: out, cacheDir: cache });
  assert.deepEqual(res.missing, ["02"]);
  assert.equal(res.narrated, 1);
  const written = JSON.parse(fs.readFileSync(path.join(out, "chapters/01.json"), "utf8"));
  assert.equal(written.pages[0].audio.rec, "01");
  assert.equal(JSON.parse(fs.readFileSync(path.join(out, "book.json"), "utf8")).narration.reader, "R");
  assert.ok(fs.existsSync(path.join(out, "coverage-report.md")));
  assert.ok(Array.isArray(res.result.errors));
  assert.throws(() => runNarrate({ source: {}, outDir: out, cacheDir: cache }), /no narration/);
});

// Unit 5d (Dec 26): Whisper sometimes drops a stretch of speech. A page it missed, between two
// well-timed pages, takes the time between them when the speaking rate is believable.
test("pageTimings: a missed page between two timed pages is filled from its neighbours", () => {
  const pages = [
    { seq: 1, kind: "text", text: "one two three four five six" },
    { seq: 2, kind: "text", text: "seven eight nine ten eleven twelve" },
    { seq: 3, kind: "text", text: "thirteen fourteen fifteen sixteen seventeen eighteen" },
  ];
  // page 2's words were not transcribed; the reader took 2.4 s for them (2.5 words/s)
  const heard = [...words("one two three four five six", 0, 0.4), ...words("thirteen fourteen fifteen sixteen seventeen eighteen", 4.8, 0.4)];
  const out = pageTimings(pages, heard, "01");
  assert.equal(out.get(1).audio.end, 2.4);
  assert.deepEqual(out.get(2).audio, { rec: "01", start: 2.4, end: 4.8, conf: 0, fill: true });
  assert.equal(out.get(3).audio.start, 4.8);
});

test("pageTimings: no fill when the gap is too short or too long for the words (title pages, a poem not read)", () => {
  const pages = [
    { seq: 1, kind: "text", text: "a long poem that the reader never read aloud at all in this recording of the book" },
    { seq: 2, kind: "text", text: "chapter one alice was beginning to get very tired" },
  ];
  const heard = words("chapter one alice was beginning to get very tired", 1.0, 0.4);
  const out = pageTimings(pages, heard, "01");
  assert.equal(out.get(1).voice, "device", "18 words in 1 s is not believable");
  // too slow: 2 words over 20 s
  const slow = pageTimings(
    [{ seq: 1, kind: "text", text: "a b c" }, { seq: 2, kind: "text", text: "x y" }, { seq: 3, kind: "text", text: "d e f" }],
    [...words("a b c", 0, 0.4), ...words("d e f", 21.2, 0.4)],
    "01",
  );
  assert.equal(slow.get(2).voice, "device");
  // a missed last page ends with the recording's last heard word
  const tail = pageTimings(
    [{ seq: 1, kind: "text", text: "a b c d" }, { seq: 2, kind: "text", text: "w x y z" }],
    [...words("a b c d", 0, 0.4), { w: "zz", s: 1.6, e: 3.2 }],
    "01",
  );
  assert.equal(tail.get(2).audio.fill, true);
  assert.equal(tail.get(2).audio.end, 3.2);
});

test("pageTimings: a recording's first page, partly heard after the LibriVox intro, starts at its first heard word", () => {
  const pages = [
    { seq: 1, kind: "text", text: "chapter iii a caucus race they were indeed a queer looking party" },
    { seq: 2, kind: "text", text: "the birds with draggled feathers the animals with their fur" },
  ];
  // intro, then the reader says "chapter three" (not "iii"), and Whisper drops "caucus race"
  const heard = words("this is a librivox recording chapter three a they were indeed a queer looking party the birds with draggled feathers the animals with their fur", 0, 0.4);
  const out = pageTimings(pages, heard, "03");
  const p1 = out.get(1).audio;
  assert.equal(p1.fill, true);
  assert.equal(p1.start, 2, "starts at 'chapter', the first heard word of the page");
  assert.equal(p1.end, out.get(2).audio.start);
  // nothing of the page heard at all (a title page): still the device voice
  const none = pageTimings([{ seq: 1, kind: "text", text: "title page words here" }, pages[1]], heard, "03");
  assert.equal(none.get(1).voice, "device");
});

// Unit C3b (Dec 26): several recordings that read one long chapter in turn (The Prophet is one page
// on Wikisource, read in 7 parts). Each recording takes the pages it reads, from where the last stopped.
test("applyNarration: recordings that share a chapter take its pages in turn", () => {
  const book = { chapters: [{ n: 1 }] };
  const chapters = [{ chapter: 1, pages: [
    { seq: 1, kind: "front", text: "the prophet a book" },
    { seq: 2, kind: "text", text: "almustafa the chosen and the beloved who was a dawn" },
    { seq: 3, kind: "text", text: "then almitra spoke again and said what of marriage" },
    { seq: 4, kind: "text", text: "and a woman who held a babe against her bosom said" },
    { seq: 5, kind: "text", text: "then said a rich man speak to us of giving" },
  ] }];
  const narration = { kind: "librivox", reader: "R", project: "p", recordings: [
    { id: "01", chapters: [1], url: "u1" }, { id: "02", chapters: [1], url: "u2" },
  ] };
  const transcripts = {
    "01": words("this is a librivox recording almustafa the chosen and the beloved who was a dawn then almitra spoke again and said what of marriage", 0, 0.4),
    "02": words("and a woman who held a babe against her bosom said then said a rich man speak to us of giving", 0, 0.4),
  };
  const r = applyNarration({ book, chapters, narration, transcripts });
  const p = chapters[0].pages;
  assert.equal(p[0].voice, "device", "the title page isn't read");
  assert.deepEqual([p[1].audio.rec, p[2].audio.rec, p[3].audio.rec, p[4].audio.rec], ["01", "01", "02", "02"]);
  assert.ok(p[3].audio.start < 1, "the second recording starts its own clock");
  assert.equal(r.narrated, 4);
  // a missing second transcript leaves its pages on the device voice
  const ch2 = structuredClone(chapters);
  applyNarration({ book, chapters: ch2, narration, transcripts: { "01": transcripts["01"] } });
  assert.deepEqual(ch2[0].pages.map((x) => x.audio?.rec || x.voice), ["device", "01", "01", "device", "device"]);
});
