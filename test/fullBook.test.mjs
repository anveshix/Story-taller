import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ALICE_STORYBOOK,
  BASKERVILLES_STORYBOOK,
  PRIDE_AND_PREJUDICE_STORYBOOK,
  TIME_MACHINE_STORYBOOK,
  TOM_SAWYER_STORYBOOK,
  THE_PROPHET_STORYBOOK,
} from "../src/data/presets.ts";
import { resolveScoreMoodForBookId } from "../src/utils/ambientScore.ts";
import {
  buildChapterIndex,
  expandFullBookPages,
  pageUsesStudioAudio,
} from "../src/utils/fullBook.ts";

const FULL_JSON_PATH = path.resolve(
  "public/assets/books/pride_and_prejudice_full.json"
);

const EXPECTED_ROMANS = [
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
  "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX",
  "XXI", "XXII", "XXIII", "XXIV", "XXV", "XXVI", "XXVII", "XXVIII", "XXIX", "XXX",
  "XXXI", "XXXII", "XXXIII", "XXXIV", "XXXV", "XXXVI", "XXXVII", "XXXVIII", "XXXIX", "XL",
  "XLI", "XLII", "XLIII", "XLIV", "XLV", "XLVI", "XLVII", "XLVIII", "XLIX", "L",
  "LI", "LII", "LIII", "LIV", "LV", "LVI", "LVII", "LVIII", "LIX", "LX",
  "LXI",
];

function loadFullJson() {
  return JSON.parse(fs.readFileSync(FULL_JSON_PATH, "utf8"));
}

test("Pride and Prejudice full JSON exists with all 61 chapters unabridged", () => {
  assert.equal(fs.existsSync(FULL_JSON_PATH), true);
  const full = loadFullJson();
  assert.equal(full.bookId, "01_pride_and_prejudice");
  assert.equal(full.gutenbergId, 1342);
  assert.equal(full.totalChapters, 61);
  assert.equal(full.chapters.length, 61);
  assert.ok(full.continuationWords > 115000, `Expected >115k words, got ${full.continuationWords}`);

  full.chapters.forEach((ch, idx) => {
    assert.equal(ch.chapterNumber, idx + 1);
    assert.equal(ch.roman, EXPECTED_ROMANS[idx]);
    assert.equal(ch.chapterTitle, `CHAPTER ${EXPECTED_ROMANS[idx]}`);
    assert.ok(ch.pages.length > 0, `${ch.chapterTitle} must have at least 1 page`);
    if (idx === 0) {
      assert.equal(ch.pages[0].isChapterStart, false);
    } else {
      assert.equal(ch.pages[0].isChapterStart, true);
    }
  });
});

test("Continuation prose joins seamlessly after Folio I.3 and ends cleanly at Chapter LXI", () => {
  const full = loadFullJson();
  const baseLastLine = PRIDE_AND_PREJUDICE_STORYBOOK.pages[2].dialogueLines.at(-1)?.text || "";
  assert.match(baseLastLine, /thinking of his marrying one of them\.”?$/);

  const firstContinuation = full.chapters[0].pages[0].paragraphs[0];
  assert.equal(firstContinuation, "“Is that his design in settling here?”");

  const finalParagraph = full.chapters[60].pages.at(-1).paragraphs.at(-1);
  assert.match(finalParagraph, /means of uniting them\.$/);
});

test("All continuation pages are clean, non-empty, and free of Gutenberg artifacts", () => {
  const full = loadFullJson();
  for (const ch of full.chapters) {
    for (const p of ch.pages) {
      assert.ok(p.paragraphs.length >= 1 && p.paragraphs.length <= 5);
      const joined = p.paragraphs.join(" ").trim();
      assert.ok(joined.length > 0);
      const wordCount = joined.split(/\s+/).length;
      assert.ok(wordCount <= 165, `${ch.chapterTitle} page too long: ${wordCount} words`);
      assert.doesNotMatch(joined, /\[Illustration|Project Gutenberg|\*\*\* START|\*\*\* END/i);
      assert.doesNotMatch(joined, /_/);
    }
  }
});

test("expandFullBookPages preserves studio opening folios and builds 61 chapter jump entries", () => {
  const full = loadFullJson();
  const expanded = expandFullBookPages(PRIDE_AND_PREJUDICE_STORYBOOK, full);

  assert.equal(expanded.isFullBookLoaded, true);
  assert.equal(expanded.totalChapters, 61);
  assert.equal(expanded.pages.length, 3 + full.continuationPages);

  // Original 3 opening folios keep their order and timings
  for (let i = 0; i < 3; i++) {
    // Dec 26: Google's demo recording is gone; the opening keeps its timeline and the device voice reads it.
    assert.equal(pageUsesStudioAudio(expanded, expanded.pages[i]), false);
    assert.equal(typeof expanded.pages[i].startSec, "number");
    assert.equal(expanded.pages[i].pageNumber, i + 1);
  }

  // Continuation folios switch to speechSynthesis & have sequential page numbers + no startSec
  for (let i = 3; i < expanded.pages.length; i++) {
    const p = expanded.pages[i];
    assert.equal(pageUsesStudioAudio(expanded, p), false);
    assert.equal(p.useSpeechNarration, true);
    assert.equal(p.startSec, undefined);
    assert.equal(p.pageNumber, i + 1);
    assert.equal(p.folioLabel, `FOLIO I.${i + 1}`);
  }

  // Chapter index contains all 61 chapters starting continuously from index 0
  const index = buildChapterIndex(expanded.pages);
  assert.equal(index.length, 61);
  assert.equal(index[0].chapterTitle, "CHAPTER I");
  assert.equal(index[0].startPageIdx, 0);
  assert.equal(index[33].chapterTitle, "CHAPTER XXXIV");
  assert.equal(index[60].chapterTitle, "CHAPTER LXI");
  const totalCounted = index.reduce((sum, entry) => sum + entry.pageCount, 0);
  assert.equal(totalCounted, expanded.pages.length);

  // Verify every chapter carries a real Wikimedia Commons Hugh Thomson plate & attribution
  assert.equal(full.chapters.length, 61);
  for (const ch of full.chapters) {
    assert.ok(ch.illustration?.url?.startsWith("https://"), `${ch.chapterTitle} missing illustration URL`);
    assert.ok(ch.illustration?.sourceUrl?.includes("commons.wikimedia.org/wiki/File:"), `${ch.chapterTitle} missing sourceUrl`);
    assert.ok(ch.illustration?.attribution?.includes("Hugh Thomson"), `${ch.chapterTitle} missing attribution`);
    assert.doesNotMatch(ch.illustration.url, /Thomson-PP-Ch(?:7|9|42|44)\.JPG/);
  }
  assert.equal(expanded.pages[3].plates?.[0]?.isArchivalScan, true);
  assert.ok(expanded.pages[3].plates?.[0]?.sourceUrl?.includes("commons.wikimedia.org"));

  // Verify verified CC0 Pillow Waltz ambient track with 0.18 automatic ducking
  assert.equal(expanded.backgroundMusicUrl, "./books/pride-and-prejudice/audio/pillow-waltz.mp3");
  assert.equal(expanded.musicDuckVolume, 0.18);
  assert.ok(expanded.musicAttribution?.includes("Pillow Waltz"));
  assert.equal(fs.existsSync(path.resolve("public/books/pride-and-prejudice/audio/pillow-waltz.mp3")), true);
});

const HOUND_JSON_PATH = path.resolve(
  "public/assets/books/hound_of_the_baskervilles_full.json"
);

const HOUND_ROMANS = [
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X",
  "XI", "XII", "XIII", "XIV", "XV",
];

test("Hound of the Baskervilles full JSON exists with all 15 chapters unabridged and clean", () => {
  assert.equal(fs.existsSync(HOUND_JSON_PATH), true);
  const hound = JSON.parse(fs.readFileSync(HOUND_JSON_PATH, "utf8"));
  assert.equal(hound.bookId, "02_hound_of_the_baskervilles");
  assert.equal(hound.gutenbergId, 2852);
  assert.equal(hound.totalChapters, 15);
  assert.equal(hound.chapters.length, 15);
  assert.ok(hound.continuationWords > 55000, `Expected >55k words, got ${hound.continuationWords}`);
  assert.equal(hound.narratorVoiceName, "Fenrir");
  assert.deepEqual(hound.dialogueVoices, ["Orus", "Fenrir"]);

  // Exact seamless join after Folio II.3
  const baseLastLine = BASKERVILLES_STORYBOOK.pages[2].dialogueLines.at(-1)?.text || "";
  assert.match(baseLastLine, /Perfectly sound!” said Holmes\.$/);
  assert.match(hound.chapters[0].pages[0].paragraphs[0], /^“And then again, there is the ‘friends of the C\.C\.H\.’/);

  // Exact ending of Chapter XV
  assert.match(hound.chapters[14].pages.at(-1).paragraphs.at(-1), /stop at Marcini’s for a little dinner on the way\?”$/);

  hound.chapters.forEach((ch, idx) => {
    assert.equal(ch.chapterNumber, idx + 1);
    assert.equal(ch.roman, HOUND_ROMANS[idx]);
    assert.match(ch.chapterTitle, new RegExp(`^CHAPTER ${HOUND_ROMANS[idx]} · `));
    assert.equal(ch.pages[0].isChapterStart, idx !== 0);
    for (const p of ch.pages) {
      assert.ok(p.paragraphs.length >= 1 && p.paragraphs.length <= 5);
      const joined = p.paragraphs.join(" ").trim();
      assert.ok(joined.length > 0);
      assert.ok(joined.split(/\s+/).length <= 165);
      assert.doesNotMatch(joined, /\[Illustration|Project Gutenberg|\*\*\* START|\*\*\* END|_/i);
    }
  });
});

test("Hound expansion preserves studio openings, Fenrir/Orus voices, D-minor score mood, and 15 unified chapters", () => {
  const hound = JSON.parse(fs.readFileSync(HOUND_JSON_PATH, "utf8"));
  const expanded = expandFullBookPages(BASKERVILLES_STORYBOOK, hound);

  assert.equal(expanded.isFullBookLoaded, true);
  assert.equal(expanded.totalChapters, 15);
  assert.equal(expanded.pages.length, 3 + hound.continuationPages);
  assert.equal(resolveScoreMoodForBookId(expanded.id), "baskervilles");

  // Studio opening pages keep MP4 playback
  for (let i = 0; i < 3; i++) {
    // Dec 26: Google's demo recording is gone; the opening keeps its timeline and the device voice reads it.
    assert.equal(pageUsesStudioAudio(expanded, expanded.pages[i]), false);
    assert.equal(typeof expanded.pages[i].startSec, "number");
  }
  // Continuation pages keep Watson (Fenrir) & Holmes (Orus) voices + no MP4 startSec
  const firstCont = expanded.pages[3];
  assert.equal(pageUsesStudioAudio(expanded, firstCont), false);
  assert.equal(firstCont.useSpeechNarration, true);
  assert.equal(firstCont.startSec, undefined);
  assert.equal(firstCont.folioLabel, "FOLIO II.4");
  const narratorLine = expanded.pages.slice(3).flatMap((p) => p.dialogueLines).find((l) => !l.isDialogue);
  assert.equal(narratorLine?.voiceName, "Fenrir");
  assert.equal(narratorLine?.speaker, "Dr. Watson (narrator)");
  const dialogueLine = expanded.pages.slice(3).flatMap((p) => p.dialogueLines).find((l) => l.isDialogue);
  assert.equal(dialogueLine?.voiceName, "Orus");

  // Unified chapter index groups Folio II.1-II.3 and Chapter I continuation into 15 exact chapters
  const index = buildChapterIndex(expanded.pages);
  assert.equal(index.length, 15);
  assert.equal(index[0].chapterTitle, "CHAPTER I · MR. SHERLOCK HOLMES");
  assert.equal(index[0].startPageIdx, 0);
  assert.equal(index[9].chapterTitle, "CHAPTER X · EXTRACT FROM THE DIARY OF DR. WATSON");
  assert.equal(index[14].chapterTitle, "CHAPTER XV · A RETROSPECTION");
  assert.equal(index.reduce((sum, entry) => sum + entry.pageCount, 0), expanded.pages.length);
});

const ALICE_JSON_PATH = path.resolve(
  "public/assets/books/alice_in_wonderland_full.json"
);

const ALICE_ROMANS = [
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII",
];

test("Alice's Adventures in Wonderland full JSON exists with all 12 chapters unabridged and 41 Tenniel plates", () => {
  assert.equal(fs.existsSync(ALICE_JSON_PATH), true);
  const alice = JSON.parse(fs.readFileSync(ALICE_JSON_PATH, "utf8"));
  assert.equal(alice.bookId, "03_alice_in_wonderland");
  assert.equal(alice.gutenbergId, 11);
  assert.equal(alice.totalChapters, 12);
  assert.equal(alice.chapters.length, 12);
  assert.ok(alice.continuationWords > 25000, `Expected >25k words, got ${alice.continuationWords}`);
  assert.equal(alice.narratorVoiceName, "Kore");
  assert.deepEqual(alice.dialogueVoices, ["Leda", "Puck"]);

  // Exact seamless join after Folio III.3
  const baseLastLine = ALICE_STORYBOOK.pages[2].dialogueLines.at(-1)?.text || "";
  assert.match(baseLastLine, /falling down a very deep well\.$/);
  assert.match(alice.chapters[0].pages[0].paragraphs[0], /^Either the well was very deep, or she fell very slowly/);

  // Clean poetic closing of Chapter XII (no printer colophon)
  const finalPara = alice.chapters[11].pages.at(-1).paragraphs.at(-1);
  assert.match(finalPara, /remembering her own child-life, and the happy summer days\.$/);
  assert.doesNotMatch(finalPara, /THE END|R\. CLAY/i);

  const uniquePlateUrls = new Set();
  alice.chapters.forEach((ch, idx) => {
    assert.equal(ch.chapterNumber, idx + 1);
    assert.equal(ch.roman, ALICE_ROMANS[idx]);
    assert.match(ch.chapterTitle, new RegExp(`^CHAPTER ${ALICE_ROMANS[idx]} · `));
    assert.equal(ch.pages[0].isChapterStart, idx !== 0);
    assert.ok(ch.illustration?.url?.startsWith("https://"));
    assert.ok(ch.illustration?.sourceUrl?.includes("commons.wikimedia.org/wiki/File:"));
    assert.ok(ch.illustration?.attribution?.includes("John Tenniel"));
    for (const p of ch.pages) {
      assert.ok(p.paragraphs.length >= 1 && p.paragraphs.length <= 5);
      const joined = p.paragraphs.join(" ").trim();
      assert.ok(joined.length > 0);
      assert.ok(joined.split(/\s+/).length <= 165, `${ch.chapterTitle} page too long: ${joined.split(/\s+/).length} words`);
      assert.doesNotMatch(joined, /\[Illustration|Project Gutenberg/i);
      assert.doesNotMatch(joined, /R\. CLAY|THE END\./);
      assert.ok(p.illustration?.url?.startsWith("https://"), `${ch.chapterTitle} page missing Tenniel plate`);
      uniquePlateUrls.add(p.illustration.url);
    }
  });
  assert.equal(uniquePlateUrls.size, 41, `Expected 41 unique chapter-mapped Tenniel plates, got ${uniquePlateUrls.size}`);
});

test("Alice expansion preserves studio openings, Kore/Leda/Puck voices, Fairytale Waltz ducking, and 12 unified chapters", () => {
  const alice = JSON.parse(fs.readFileSync(ALICE_JSON_PATH, "utf8"));
  const expanded = expandFullBookPages(ALICE_STORYBOOK, alice);

  assert.equal(expanded.isFullBookLoaded, true);
  assert.equal(expanded.totalChapters, 12);
  assert.equal(expanded.pages.length, 3 + alice.continuationPages);
  assert.equal(resolveScoreMoodForBookId(expanded.id), "wonderland");

  // Studio opening pages keep MP4 playback
  for (let i = 0; i < 3; i++) {
    // Dec 26: Google's demo recording is gone; the opening keeps its timeline and the device voice reads it.
    assert.equal(pageUsesStudioAudio(expanded, expanded.pages[i]), false);
    assert.equal(typeof expanded.pages[i].startSec, "number");
  }
  // Continuation pages switch to speechSynthesis, keep Kore/Leda/Puck voices & Tenniel archival plate
  const firstCont = expanded.pages[3];
  assert.equal(pageUsesStudioAudio(expanded, firstCont), false);
  assert.equal(firstCont.useSpeechNarration, true);
  assert.equal(firstCont.startSec, undefined);
  assert.equal(firstCont.folioLabel, "FOLIO III.4");
  assert.equal(firstCont.plates?.[0]?.isArchivalScan, true);
  assert.ok(firstCont.plates?.[0]?.title?.startsWith("John Tenniel · 1866 · "));
  assert.ok(firstCont.plates?.[0]?.sourceUrl?.includes("commons.wikimedia.org"));

  const narratorLine = expanded.pages.slice(3).flatMap((p) => p.dialogueLines).find((l) => !l.isDialogue);
  assert.equal(narratorLine?.voiceName, "Kore");
  assert.equal(narratorLine?.speaker, "Narrator");
  const dialogueLine = expanded.pages.slice(3).flatMap((p) => p.dialogueLines).find((l) => l.isDialogue);
  assert.equal(dialogueLine?.voiceName, "Leda");

  // CC BY 3.0 Fairytale Waltz ambient music with automatic 18% ducking
  assert.equal(expanded.backgroundMusicUrl, "./books/alice-1866/audio/fairytale-waltz.mp3");
  assert.equal(expanded.musicDuckVolume, 0.18);
  assert.ok(expanded.musicAttribution?.includes("Fairytale Waltz"));
  assert.equal(fs.existsSync(path.resolve("public/books/alice-1866/audio/fairytale-waltz.mp3")), true);

  // Unified chapter index groups Folios III.1–III.3 and Chapter I continuation into 12 exact chapters
  const index = buildChapterIndex(expanded.pages);
  assert.equal(index.length, 12);
  assert.equal(index[0].chapterTitle, "CHAPTER I · DOWN THE RABBIT-HOLE");
  assert.equal(index[0].startPageIdx, 0);
  assert.equal(index[6].chapterTitle, "CHAPTER VII · A MAD TEA-PARTY");
  assert.equal(index[11].chapterTitle, "CHAPTER XII · ALICE’S EVIDENCE");
  assert.equal(index.reduce((sum, entry) => sum + entry.pageCount, 0), expanded.pages.length);
});

const TIME_MACHINE_JSON_PATH = path.resolve(
  "public/assets/books/time_machine_full.json"
);

test("The Time Machine full JSON exists with all 17 chapters unabridged and local plates", () => {
  assert.equal(fs.existsSync(TIME_MACHINE_JSON_PATH), true);
  const tm = JSON.parse(fs.readFileSync(TIME_MACHINE_JSON_PATH, "utf8"));
  assert.equal(tm.bookId, "04_the_time_machine");
  assert.equal(tm.gutenbergId, 35);
  assert.equal(tm.totalChapters, 17);
  assert.equal(tm.chapters.length, 17);
  assert.ok(tm.continuationWords > 30000, `Expected >30k words, got ${tm.continuationWords}`);
  assert.equal(tm.narratorVoiceName, "Fenrir");
  assert.deepEqual(tm.dialogueVoices, ["Orus", "Iapetus", "Charon"]);

  // Exact seamless join after Folio IV.3
  const baseLastLine = TIME_MACHINE_STORYBOOK.pages[2].dialogueLines.at(-1)?.text || "";
  assert.match(baseLastLine, /Length, Breadth, Thickness, and—Duration\.”$/);
  assert.match(
    tm.chapters[0].pages[0].paragraphs[0],
    /^But through a natural infirmity of the flesh/
  );

  // Clean Epilogue closing
  assert.match(
    tm.chapters[16].pages.at(-1).paragraphs.at(-1),
    /gratitude and a mutual tenderness still lived on in the heart of man\.$/
  );

  const uniquePlatePaths = new Set();
  tm.chapters.forEach((ch, idx) => {
    assert.equal(ch.chapterNumber, idx + 1);
    assert.equal(ch.pages[0].isChapterStart, idx !== 0);
    assert.ok(ch.illustration?.url?.startsWith("./books/time-machine-1895/img/"));
    const diskPath = path.resolve("public", ch.illustration.url.replace(/^\.\//, ""));
    assert.equal(fs.existsSync(diskPath), true, `Missing local plate file: ${diskPath}`);
    // Dec 26: our own drawings (no outside source) replaced the 1950 Finlay and Saunders plates.
    if (/^Original drawing for Echoes in Ink/.test(ch.illustration.attribution || "")) {
      assert.equal(ch.illustration.sourceUrl, undefined);
    } else {
      assert.ok(ch.illustration?.sourceUrl?.includes("commons.wikimedia.org/wiki/File:"));
    }
    uniquePlatePaths.add(ch.illustration.url);
    for (const p of ch.pages) {
      assert.ok(p.paragraphs.length >= 1 && p.paragraphs.length <= 5);
      const joined = p.paragraphs.join(" ").trim();
      assert.ok(joined.length > 0);
      assert.ok(joined.split(/\s+/).length <= 165, `${ch.chapterTitle} page too long: ${joined.split(/\s+/).length} words`);
      assert.doesNotMatch(joined, /\[Illustration|Project Gutenberg|\*\*\* START|\*\*\* END|_/i);
    }
  });
  assert.equal(uniquePlatePaths.size, 8);
});

test("The Time Machine expansion preserves studio openings, voices, blendMode, Dreamer ducking, and 17 unified chapters", () => {
  const tm = JSON.parse(fs.readFileSync(TIME_MACHINE_JSON_PATH, "utf8"));
  const expanded = expandFullBookPages(TIME_MACHINE_STORYBOOK, tm);

  assert.equal(expanded.isFullBookLoaded, true);
  assert.equal(expanded.totalChapters, 17);
  assert.equal(expanded.pages.length, 3 + tm.continuationPages);
  assert.equal(resolveScoreMoodForBookId(expanded.id), "timemachine");

  for (let i = 0; i < 3; i++) {
    // Dec 26: Google's demo recording is gone; the opening keeps its timeline and the device voice reads it.
    assert.equal(pageUsesStudioAudio(expanded, expanded.pages[i]), false);
    assert.equal(typeof expanded.pages[i].startSec, "number");
  }
  const firstCont = expanded.pages[3];
  assert.equal(pageUsesStudioAudio(expanded, firstCont), false);
  assert.equal(firstCont.useSpeechNarration, true);
  assert.equal(firstCont.startSec, undefined);
  assert.equal(firstCont.folioLabel, "FOLIO IV.4");
  assert.equal(firstCont.plates?.[0]?.isArchivalScan, true);
  assert.equal(firstCont.plates?.[0]?.blendMode, "normal");

  const index = buildChapterIndex(expanded.pages);
  assert.equal(index.length, 17);
  assert.equal(index[0].chapterTitle, "CHAPTER I · INTRODUCTION");
  assert.equal(index[0].startPageIdx, 0);
  assert.equal(index[9].chapterTitle, "CHAPTER X · WHEN NIGHT CAME");
  assert.equal(expanded.pages[index[9].startPageIdx].plates?.[0]?.blendMode, "normal");
  assert.equal(expanded.pages[index[8].startPageIdx].plates?.[0]?.blendMode, "multiply");
  assert.equal(index[16].chapterTitle, "EPILOGUE");
  assert.equal(index.reduce((sum, entry) => sum + entry.pageCount, 0), expanded.pages.length);

  assert.equal(expanded.backgroundMusicUrl, "./books/time-machine-1895/audio/dreamer.mp3");
  assert.equal(expanded.musicDuckVolume, 0.18);
  assert.ok(expanded.musicAttribution?.includes("Dreamer"));
  assert.equal(fs.existsSync(path.resolve("public/books/time-machine-1895/audio/dreamer.mp3")), true);
});

const TOM_SAWYER_JSON_PATH = path.resolve(
  "public/assets/books/tom_sawyer_full.json"
);

test("The Adventures of Tom Sawyer full JSON exists with all 36 chapters unabridged and 36 unique 1876 plates", () => {
  assert.equal(fs.existsSync(TOM_SAWYER_JSON_PATH), true);
  const ts = JSON.parse(fs.readFileSync(TOM_SAWYER_JSON_PATH, "utf8"));
  assert.equal(ts.bookId, "05_tom_sawyer");
  assert.equal(ts.gutenbergId, 74);
  assert.equal(ts.totalChapters, 36);
  assert.equal(ts.chapters.length, 36);
  assert.ok(ts.continuationWords > 68000, `Expected >68k words, got ${ts.continuationWords}`);
  assert.equal(ts.narratorVoiceName, "Charon");
  assert.deepEqual(ts.dialogueVoices, ["Puck", "Aoede"]);

  // Exact seamless join after Folio V.3
  const baseLastLine = TOM_SAWYER_STORYBOOK.pages[2].dialogueLines.at(-1)?.text || "";
  assert.match(baseLastLine, /and then broke into a gentle laugh\.$/);
  assert.match(
    ts.chapters[0].pages[0].paragraphs[0],
    /^“Hang the boy, can’t I never learn anything\?/
  );

  // Clean Conclusion closing
  assert.match(
    ts.chapters[35].pages.at(-1).paragraphs.at(-1),
    /wisest not to reveal any of that part of their lives at present\.$/
  );

  const uniquePlateUrls = new Set();
  ts.chapters.forEach((ch, idx) => {
    assert.equal(ch.chapterNumber, idx + 1);
    assert.equal(ch.pages[0].isChapterStart, idx !== 0);
    assert.ok(ch.illustration?.url?.startsWith("https://upload.wikimedia.org/"));
    assert.ok(ch.illustration?.sourceUrl?.includes("commons.wikimedia.org/wiki/File:"));
    assert.ok(ch.illustration?.attribution?.includes("True Williams"));
    uniquePlateUrls.add(ch.illustration.url);
    for (const p of ch.pages) {
      assert.ok(p.paragraphs.length >= 1 && p.paragraphs.length <= 5);
      const joined = p.paragraphs.join(" ").trim();
      assert.ok(joined.length > 0);
      assert.ok(joined.split(/\s+/).length <= 165, `${ch.chapterTitle} page too long: ${joined.split(/\s+/).length} words`);
      assert.doesNotMatch(joined, /\[Illustration|Project Gutenberg|\*\*\* START|\*\*\* END|_/i);
    }
  });
  assert.equal(uniquePlateUrls.size, 36);
});

test("The Adventures of Tom Sawyer expansion preserves studio openings, voices, Porch Swing Days ducking, and 36 unified chapters", () => {
  const ts = JSON.parse(fs.readFileSync(TOM_SAWYER_JSON_PATH, "utf8"));
  const expanded = expandFullBookPages(TOM_SAWYER_STORYBOOK, ts);

  assert.equal(expanded.isFullBookLoaded, true);
  assert.equal(expanded.totalChapters, 36);
  assert.equal(expanded.pages.length, 3 + ts.continuationPages);
  assert.equal(resolveScoreMoodForBookId(expanded.id), "tomsawyer");

  for (let i = 0; i < 3; i++) {
    // Dec 26: Google's demo recording is gone; the opening keeps its timeline and the device voice reads it.
    assert.equal(pageUsesStudioAudio(expanded, expanded.pages[i]), false);
    assert.equal(typeof expanded.pages[i].startSec, "number");
  }
  const firstCont = expanded.pages[3];
  assert.equal(pageUsesStudioAudio(expanded, firstCont), false);
  assert.equal(firstCont.useSpeechNarration, true);
  assert.equal(firstCont.startSec, undefined);
  assert.equal(firstCont.folioLabel, "FOLIO V.4");
  assert.equal(firstCont.plates?.[0]?.isArchivalScan, true);
  assert.equal(firstCont.plates?.[0]?.blendMode, "multiply");
  assert.ok(firstCont.plates?.[0]?.title?.startsWith("True Williams · 1876 · "));

  const index = buildChapterIndex(expanded.pages);
  assert.equal(index.length, 36);
  assert.equal(index[0].chapterTitle, "CHAPTER I · Y-O-U-U TOM—AUNT POLLY DECIDES UPON HER DUTY");
  assert.equal(index[0].startPageIdx, 0);
  assert.equal(index[1].chapterTitle, "CHAPTER II · THE GLORIOUS WHITEWASHER");
  assert.equal(index[35].chapterTitle, "CONCLUSION");
  assert.equal(index.reduce((sum, entry) => sum + entry.pageCount, 0), expanded.pages.length);

  assert.equal(expanded.backgroundMusicUrl, "./books/tom-sawyer-1876/audio/porch-swing-days.mp3");
  assert.equal(expanded.musicDuckVolume, 0.18);
  assert.ok(expanded.musicAttribution?.includes("Porch Swing Days"));
  assert.equal(fs.existsSync(path.resolve("public/books/tom-sawyer-1876/audio/porch-swing-days.mp3")), true);
});

// The Prophet's old classic file (public/assets/books/the_prophet_full.json) never existed in the
// repo, so its two tests always failed. Unit C3 builds the complete 1926 edition instead, and
// test/completeBooks.test.mjs checks it page by page.
