// Stage 4 (unit tests, written first) for Unit 4 — Wikisource client and full build run.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createWikisourceClient, licenseFromMeta } from "../lib/wikisource.mjs";
import { runBuild, runVerify, readBookDir, politeGet } from "../lib/pipeline.mjs";

// A tiny fake Wikisource: 4-page scan, 2 chapters, 1 Commons plate.
function fakeApi() {
  const calls = [];
  const pageWikitext = {
    1: "<noinclude>{{rh||DEMO|}}</noinclude>DEMO BOOK<noinclude></noinclude>",
    2: "<noinclude>{{rh|1|DEMO|}}</noinclude>[[File:Plate One.png|200px]]\nFirst page.<noinclude></noinclude>",
    3: "<noinclude></noinclude>Second page.<noinclude></noinclude>",
    4: "<noinclude></noinclude>THE END<noinclude></noinclude>",
  };
  const html = {
    "DEMO BOOK": "<p>DEMO BOOK</p>",
    "[[File:Plate One.png|200px]]\nFirst page.":
      '<p><a href="/wiki/File:Plate_One.png" class="mw-file-description"><img></a>\nFirst page.</p>',
    "Second page.": "<p>Second page.</p>",
    "THE END": "<p>THE END</p>",
  };
  async function fetchImpl(url, opts = {}) {
    const u = new URL(url);
    const params = opts.body ? new URLSearchParams(opts.body) : u.searchParams;
    calls.push(Object.fromEntries(params));
    let body;
    if (params.get("action") === "parse") {
      // mimic MediaWiki: render each wrapped page body, keep the wrapper divs
      const rendered = params.get("text").replace(/<div id="(bp-page-\d+)">\n([\s\S]*?)\n<\/div>/g,
        (_, id, inner) => `<div id="${id}">${html[inner] ?? "<p>?</p>"}</div>`);
      body = { parse: { text: `<div class="mw-parser-output">${rendered}</div>` } };
    } else if (params.get("generator") === "allpages") {
      body = {
        query: {
          pages: [
            { title: "Demo/Chapter 2", revisions: [{ slots: { main: { content: '{{header|section=Chapter II}}<pages index="Demo.djvu" from=4 to=4 />' } } }] },
            { title: "Demo/Chapter 1", revisions: [{ slots: { main: { content: '{{header|section=Chapter I}}<pages index="Demo.djvu" from=2 to=3 />' } } }] },
          ],
        },
      };
    } else if (params.get("prop") === "imageinfo" && params.get("titles") === "File:Demo.djvu") {
      body = { query: { pages: [{ title: "File:Demo.djvu", imageinfo: [{ pagecount: 4, descriptionurl: "https://commons.example/File:Demo.djvu" }] }] } };
    } else if (params.get("prop") === "imageinfo") {
      body = {
        query: {
          pages: [{
            title: "File:Plate One.png",
            imageinfo: [{
              thumburl: "https://upload.example/plate1.png",
              url: "https://upload.example/plate1-full.png",
              descriptionurl: "https://commons.example/File:Plate_One.png",
              extmetadata: {
                LicenseShortName: { value: "Public domain" },
                Artist: { value: '<a href="x">John Tenniel</a>' },
              },
            }],
          }],
        },
      };
    } else if (params.get("titles")?.startsWith("Index:")) {
      body = { query: { pages: [{ title: "Index:Demo.djvu", revisions: [{ slots: { main: { content: "<pagelist 1=Cover 2=1 />" } } }] }] } };
    } else if (params.get("titles")?.startsWith("Page:")) {
      const titles = params.get("titles").split("|");
      body = {
        query: {
          pages: titles.map((t) => {
            const seq = Number(t.split("/").pop());
            if (!pageWikitext[seq]) return { title: t, missing: true };
            return {
              title: t,
              proofread: { quality: seq === 3 ? 4 : 3 },
              revisions: [{ slots: { main: { content: pageWikitext[seq] } } }],
            };
          }),
        },
      };
    } else if (params.get("titles") === "Demo") {
      body = { query: { pages: [{ title: "Demo", revisions: [{ slots: { main: { content: "{{header|title=Demo}}" } } }] }] } };
    } else {
      body = { error: { info: "unexpected " + JSON.stringify(Object.fromEntries(params)) } };
    }
    return { ok: true, status: 200, json: async () => body, arrayBuffer: async () => new ArrayBuffer(8) };
  }
  return { fetchImpl, calls };
}

const source = {
  id: "demo",
  title: "Demo",
  author: "A. Writer",
  lang: "en",
  year: "1866",
  edition: "Demo Press",
  wikisource: { site: "en.wikisource.org", title: "Demo" },
  licence: { india: "PD", us: "PD" },
};

test("licenseFromMeta reads Commons metadata and strips HTML", () => {
  assert.deepEqual(
    licenseFromMeta({ LicenseShortName: { value: "CC0" }, LicenseUrl: { value: "https://cc/0" }, Artist: { value: "<b>A</b> &amp; B" } }),
    { license: "CC0", licenseUrl: "https://cc/0", artist: "A & B" },
  );
  assert.deepEqual(licenseFromMeta(undefined), { license: "", licenseUrl: "", artist: "" });
});

test("client batches page fetches and reports missing pages", async () => {
  const { fetchImpl, calls } = fakeApi();
  const client = createWikisourceClient({ site: "en.wikisource.org", fetchImpl, delayMs: 0 });
  const got = await client.fetchPages("Demo.djvu", 5);
  assert.equal(got.get(5).exists, false);
  assert.equal(got.get(2).text, "First page.");
  assert.deepEqual(got.get(2).images, [{ file: "Plate One.png", caption: "" }]);
  assert.equal(got.get(3).quality, 4);
  const pageQueries = calls.filter((c) => c.titles?.startsWith("Page:"));
  assert.equal(pageQueries.length, 1, "5 pages fit in one batch of 50");
  assert.equal(calls.filter((c) => c.action === "parse").length, 1, "4 page bodies rendered in one parse call");
  assert.ok(calls.every((c) => c.format === "json"));
});

test("client surfaces API errors", async () => {
  const client = createWikisourceClient({
    site: "x",
    delayMs: 0,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ error: { info: "bad" } }) }),
  });
  await assert.rejects(client.pageCount("A.djvu"), /Wikisource API error: bad/);
  const down = createWikisourceClient({
    site: "x",
    delayMs: 0,
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
  });
  await assert.rejects(down.pageCount("A.djvu"), /HTTP 503/);
});

test("runBuild writes a complete, verified book folder", async () => {
  const { fetchImpl } = fakeApi();
  const client = createWikisourceClient({ site: "en.wikisource.org", fetchImpl, delayMs: 0 });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "book-"));
  const result = await runBuild({ source, client, outDir, fetchImpl, download: { delayMs: 0, baseMs: 0 } });
  assert.deepEqual(result.errors, []);
  assert.ok(fs.existsSync(path.join(outDir, "book.json")));
  assert.ok(fs.existsSync(path.join(outDir, "img/p0002-1.png")));
  assert.ok(fs.existsSync(path.join(outDir, "coverage-report.md")));
  const book = JSON.parse(fs.readFileSync(path.join(outDir, "book.json"), "utf8"));
  assert.equal(book.edition.pages, 4);
  assert.deepEqual(book.chapters.map((c) => c.n), [0, 1, 2]);
  const ch1 = JSON.parse(fs.readFileSync(path.join(outDir, "chapters/01.json"), "utf8"));
  assert.equal(ch1.pages[0].printed, "1");

  // runVerify re-reads the folder from disk
  fs.rmSync(path.join(outDir, "coverage-report.md"));
  const again = runVerify(outDir, { writeReport: true });
  assert.ok(fs.existsSync(path.join(outDir, "coverage-report.md")), "verify rewrites the report");
  assert.deepEqual(again.errors, []);
  assert.equal(again.stats.pages, 4);

  // tamper: delete a page from a chapter file -> verify fails
  ch1.pages.pop();
  fs.writeFileSync(path.join(outDir, "chapters/01.json"), JSON.stringify(ch1));
  const bad = runVerify(outDir);
  assert.match(bad.errors.join("\n"), /page 3 is missing/);
  const listed = readBookDir(outDir).files.map((f) => f.path).sort();
  assert.ok(listed.includes("img/p0002-1.png"));
});

test("client follows continuation, skips files without info, and leaves empty pages unrendered", async () => {
  const calls = [];
  let round = 0;
  const fetchImpl = async (url, opts = {}) => {
    const params = opts.body ? new URLSearchParams(opts.body) : new URL(url).searchParams;
    calls.push(Object.fromEntries(params));
    let body;
    if (params.get("generator") === "allpages") {
      round++;
      body = round === 1
        ? { query: { pages: [{ title: "B/1", revisions: [{ content: "legacy" }] }] }, continue: { gapcontinue: "B/2" } }
        : { query: { pages: [{ title: "B/2", revisions: [] }] } };
    } else if (params.get("prop") === "imageinfo") {
      body = { query: { pages: [{ title: "File:Gone.png" }, { title: "File:Has Info.png", imageinfo: [{ url: "https://u/full.png" }] }] } };
    } else if (params.get("titles")?.startsWith("Page:")) {
      body = { query: { pages: [{ title: "Page:B.djvu/1", revisions: [{ slots: { main: { content: "<noinclude>x</noinclude>" } } }] }] } };
    } else {
      body = { query: { pages: [{ title: "B" }] } };
    }
    return { ok: true, status: 200, json: async () => body };
  };
  const client = createWikisourceClient({ site: "s", fetchImpl, delayMs: 0 });
  const subs = await client.chapterPages("B");
  assert.deepEqual(subs.map((s) => [s.title, s.wikitext]), [["B", ""], ["B/1", "legacy"], ["B/2", ""]]);
  assert.equal(calls.filter((c) => c.generator).at(-1).gapcontinue, "B/2");
  const info = await client.imageInfo(["Gone.png", "Has Info.png", "Has Info.png"]);
  assert.equal(info.has("Gone.png"), false);
  assert.equal(info.get("Has_Info.png").thumbUrl, "https://u/full.png");
  assert.equal(info.get("Has Info.png").license, "");
  const pages = await client.fetchPages("B.djvu", 1);
  assert.deepEqual(pages.get(1), { exists: true, quality: null, text: "", images: [] });
  assert.equal(calls.some((c) => c.action === "parse"), false, "an empty body is not sent to the parser");
  await assert.rejects(
    createWikisourceClient({ site: "s", delayMs: 0, fetchImpl: async () => ({ ok: true, json: async () => ({ query: { pages: [{}] } }) }) }).pageCount("Z.djvu"),
    /No page count/,
  );
});

test("client backs off on 429 and maxlag, then succeeds; gives up after maxTries", async () => {
  const seen = [];
  const replies = [
    { ok: false, status: 429, headers: { get: () => "0" } },
    { ok: true, status: 200, json: async () => ({ error: { code: "maxlag", info: "lag" } }) },
    { ok: true, status: 200, json: async () => ({ query: { pages: [{ imageinfo: [{ pagecount: 7 }] }] } }) },
  ];
  const client = createWikisourceClient({
    site: "s", delayMs: 0, retryBaseMs: 0,
    fetchImpl: async () => { const r = replies[seen.length]; seen.push(r.status); return r; },
  });
  assert.deepEqual(await client.pageCount("A.djvu"), { pages: 7, scanUrl: "" });
  assert.deepEqual(seen, [429, 200, 200]);
  const stuck = createWikisourceClient({
    site: "s", delayMs: 0, retryBaseMs: 0, maxTries: 2,
    fetchImpl: async () => ({ ok: false, status: 429, headers: { get: () => null } }),
  });
  await assert.rejects(stuck.pageCount("A.djvu"), /HTTP 429/);
});

test("a render that loses a page marker is an error, not a silent skip", async () => {
  const fetchImpl = async (url, opts = {}) => {
    const params = opts.body ? new URLSearchParams(opts.body) : new URL(url).searchParams;
    const body = params.get("action") === "parse"
      ? { parse: { text: "<p>nothing</p>" } }
      : { query: { pages: [{ title: "Page:C.djvu/1", revisions: [{ slots: { main: { content: "Some text" } } }] }] } };
    return { ok: true, status: 200, json: async () => body };
  };
  const client = createWikisourceClient({ site: "s", fetchImpl, delayMs: 0 });
  await assert.rejects(client.fetchPages("C.djvu", 1), /Render lost page 1 of C.djvu/);
});

test("politeGet retries image downloads on 429 and stops after the last try", async () => {
  const statuses = [429, 503, 200];
  let i = 0;
  const res = await politeGet(async () => ({ ok: statuses[i] === 200, status: statuses[i++], headers: { get: () => null } }), "u", { baseMs: 0, delayMs: 0 });
  assert.equal(res.status, 200);
  assert.equal(i, 3);
  const last = await politeGet(async () => ({ ok: false, status: 429, headers: { get: () => "0" } }), "u", { tries: 2, baseMs: 0, delayMs: 0 });
  assert.equal(last.status, 429);
});

test("politeGet with default pacing returns the first good answer", async () => {
  const res = await politeGet(async () => ({ ok: true, status: 200 }), "u");
  assert.equal(res.status, 200);
});

test("runBuild resumes: keeps downloaded images, removes stale files, fetches only what is missing", async () => {
  const { fetchImpl } = fakeApi();
  const client = createWikisourceClient({ site: "en.wikisource.org", fetchImpl, delayMs: 0 });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "book-"));
  fs.mkdirSync(path.join(outDir, "img"), { recursive: true });
  fs.writeFileSync(path.join(outDir, "img/p0002-1.png"), "kept");
  fs.writeFileSync(path.join(outDir, "img/old.png"), "stale");
  const imageGets = [];
  const spy = async (url, opts) => { if (url.startsWith("https://upload")) imageGets.push(url); return fetchImpl(url, opts); };
  const logs = [];
  const result = await runBuild({ source, client, outDir, fetchImpl: spy, download: { delayMs: 0, baseMs: 0 }, log: (m) => logs.push(m) });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(imageGets, [], "image already on disk is not downloaded again");
  assert.equal(fs.readFileSync(path.join(outDir, "img/p0002-1.png"), "utf8"), "kept");
  assert.equal(fs.existsSync(path.join(outDir, "img/old.png")), false);
  assert.ok(logs.some((l) => /Images: 1 total, 0 downloaded this run/.test(l)));
});

test("network errors and timeouts are retried, then reported", async () => {
  let n = 0;
  const client = createWikisourceClient({
    site: "s", delayMs: 0, retryBaseMs: 0, maxTries: 3,
    fetchImpl: async () => { n++; if (n < 3) throw new Error("socket hang up"); return { ok: true, status: 200, json: async () => ({ query: { pages: [{ imageinfo: [{ pagecount: 2 }] }] } }) }; },
  });
  assert.equal((await client.pageCount("A.djvu")).pages, 2);
  const dead = createWikisourceClient({ site: "s", delayMs: 0, retryBaseMs: 0, maxTries: 2, fetchImpl: async () => { throw new Error("timed out"); } });
  await assert.rejects(dead.pageCount("A.djvu"), /HTTP 0 \(timed out\)/);
  let m = 0;
  const res = await politeGet(async () => { m++; if (m === 1) throw new Error("reset"); return { ok: true, status: 200 }; }, "u", { baseMs: 0, delayMs: 0 });
  assert.equal(res.status, 200);
  const gone = await politeGet(async () => { throw new Error("reset"); }, "u", { tries: 1, delayMs: 0 });
  assert.equal(gone.status, 0);
});

// Unit 4d (Dec 26): a music bed or other file added to the book folder by hand, with its own
// credits.json entry, survives a rebuild (run 6 had deleted Alice's Fairytale Waltz).
test("runBuild keeps hand-added files that have a credit entry, with their credit", async () => {
  const { fetchImpl } = fakeApi();
  const client = createWikisourceClient({ site: "en.wikisource.org", fetchImpl, delayMs: 0 });
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "book-"));
  fs.mkdirSync(path.join(outDir, "audio"), { recursive: true });
  fs.writeFileSync(path.join(outDir, "audio/waltz.mp3"), "music");
  fs.writeFileSync(path.join(outDir, "audio/uncredited.mp3"), "x");
  const musicCredit = { path: "audio/waltz.mp3", source: "s", license: "CC BY 3.0", licenseUrl: "u", author: "K", basis: "b" };
  const gone = { path: "audio/missing.mp3", source: "s", license: "CC0", licenseUrl: "", author: "", basis: "" };
  fs.writeFileSync(path.join(outDir, "credits.json"), JSON.stringify({ files: [musicCredit, gone] }));
  const result = await runBuild({ source, client, outDir, fetchImpl, download: { delayMs: 0, baseMs: 0 } });
  assert.deepEqual(result.errors, []);
  assert.equal(fs.readFileSync(path.join(outDir, "audio/waltz.mp3"), "utf8"), "music");
  assert.equal(fs.existsSync(path.join(outDir, "audio/uncredited.mp3")), false);
  const credits = JSON.parse(fs.readFileSync(path.join(outDir, "credits.json"), "utf8"));
  assert.deepEqual(credits.files.filter((f) => f.path.startsWith("audio/")), [musicCredit]);
  assert.ok(credits.files.some((f) => f.path === "img/p0002-1.png"));
  // a broken credits.json from before is not fatal: nothing extra is kept
  fs.writeFileSync(path.join(outDir, "credits.json"), "{not json");
  const again = await runBuild({ source, client, outDir, fetchImpl, download: { delayMs: 0, baseMs: 0 } });
  assert.deepEqual(again.errors, []);
  assert.equal(fs.existsSync(path.join(outDir, "audio/waltz.mp3")), false);
});

// Unit C3a: find a music file on Commons by search when its exact file name isn't known.
test("client.findFile lists files by name prefix and returns the first that matches, or null", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    seen.push(Object.fromEntries(u.searchParams));
    return { ok: true, status: 200, json: async () => ({ query: { allimages: [{ name: "Meditation_Impromptu_01_(ISRC_USUAN1100161).mp3" }, { name: "Meditation_Impromptu_01_extra.ogg" }] } }) };
  };
  const client = createWikisourceClient({ site: "commons.wikimedia.org", fetchImpl, delayMs: 0 });
  assert.equal(await client.findFile("Meditation Impromptu 01", "^Meditation Impromptu 01 \\(ISRC"), "Meditation Impromptu 01 (ISRC USUAN1100161).mp3");
  assert.equal(seen[0].list, "allimages");
  assert.equal(seen[0].aiprefix, "Meditation_Impromptu_01");
  assert.equal(await client.findFile("x", "^Nothing"), null);
});

test("runBuild: a music search that finds nothing stops the build before any fetching", async () => {
  const source = { id: "x", title: "X", wikisource: { title: "X" }, music: { file: "audio/m.mp3", title: "M", search: { query: "q", match: "^M" } } };
  const commons = { findFile: async () => null };
  await assert.rejects(runBuild({ source, client: {}, commons, outDir: "/nonexistent" }), /No Commons file matches the music search "q"/);
});

test("runBuild: a music search that matches names the file, then the build goes on", async () => {
  const source = { id: "x", title: "X", wikisource: { title: "X" }, music: { file: "audio/m.mp3", title: "M", search: { query: "q", match: "^M" } } };
  const logs = [];
  const commons = { findFile: async () => "M (ISRC 1).mp3" };
  const client = { chapterPages: async () => { throw new Error("stop here"); } };
  await assert.rejects(runBuild({ source, client, commons, outDir: "/nonexistent", log: (m) => logs.push(m) }), /stop here/);
  assert.ok(logs.includes("Music: M (ISRC 1).mp3"));
});

test("client waits and tries again when search is too busy", async () => {
  const replies = [
    { ok: true, status: 200, json: async () => ({ error: { code: "search-too-busy", info: "Search is currently too busy. Please try again later." } }) },
    { ok: true, status: 200, json: async () => ({ query: { allimages: [{ name: "M_(ISRC_1).mp3" }] } }) },
  ];
  let n = 0;
  const client = createWikisourceClient({ site: "s", delayMs: 0, retryBaseMs: 0, fetchImpl: async () => replies[n++] });
  assert.equal(await client.findFile("q", "^M"), "M (ISRC 1).mp3");
  assert.equal(n, 2);
});

test("runBuild: several music searches are tried in order until one finds a file", async () => {
  const source = { id: "x", title: "X", wikisource: { title: "X" }, music: { file: "audio/m.mp3", title: "M", search: [{ query: "a", match: "^A" }, { query: "b", match: "^B" }] } };
  const asked = [];
  const commons = { findFile: async (q) => { asked.push(q); return q === "b" ? "B (ISRC 2).mp3" : null; } };
  const client = { chapterPages: async () => { throw new Error("stop here"); } };
  const logs = [];
  await assert.rejects(runBuild({ source, client, commons, outDir: "/nonexistent", log: (m) => logs.push(m) }), /stop here/);
  assert.deepEqual(asked, ["a", "b"]);
  assert.ok(logs.includes("Music: B (ISRC 2).mp3"));
});

test("musicTitleFromFile drops the ISRC code and the extension", async () => {
  const { musicTitleFromFile } = await import("../lib/pipeline.mjs");
  assert.equal(musicTitleFromFile("Dark Walk (ISRC USUAN1100123).mp3"), "Dark Walk");
  assert.equal(musicTitleFromFile("Lightless_Dawn.ogg"), "Lightless Dawn");
});

// Unit C4: when a work's main Wikisource page lists several editions, the source names the scan,
// and the build finds the main page that transcludes that scan's pages.
test("client.workForIndex finds the main page whose chapters transclude the scan", async () => {
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const t = u.searchParams.get("titles");
    const n = Number(t.split("/").pop());
    const pages = [{ title: t, transcludedin: n === 30 ? [{ ns: 0, title: "The Hound of the Baskervilles (Newnes)/Chapter 3" }, { ns: 0, title: "The Hound of the Baskervilles (Newnes)/Chapter 3" }] : [] }];
    return { ok: true, status: 200, json: async () => ({ query: { pages } }) };
  };
  const client = createWikisourceClient({ site: "s", fetchImpl, delayMs: 0 });
  assert.equal(await client.workForIndex("Hound of Baskervilles.djvu", [10, 30, 60]), "The Hound of the Baskervilles (Newnes)");
  const none = createWikisourceClient({ site: "s", delayMs: 0, fetchImpl: async (url) => ({ ok: true, status: 200, json: async () => ({ query: { pages: [{ title: new URL(url).searchParams.get("titles") }] } }) }) });
  assert.equal(await none.workForIndex("X.djvu", [5]), null);
});

test("runBuild: a source that names only the scan reads the main page found for it", async () => {
  const source = { id: "x", title: "X", wikisource: { index: "X.djvu" } };
  let asked;
  const client = { workForIndex: async () => "X (1902)", chapterPages: async (t) => { asked = t; throw new Error("stop here"); } };
  await assert.rejects(runBuild({ source, client, outDir: "/nonexistent" }), /stop here/);
  assert.equal(asked, "X (1902)");
  const lost = { workForIndex: async () => null };
  await assert.rejects(runBuild({ source, client: lost, outDir: "/nonexistent" }), /No Wikisource page transcludes X\.djvu/);
});
