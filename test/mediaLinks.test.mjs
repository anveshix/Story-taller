// Stage 4 (tests first) — Unit C2: every remote picture and track the app links to must load.
import test from "node:test";
import assert from "node:assert/strict";
import { remoteMediaUrls, originalCommonsUrl, checkLinks } from "../tools/media-check/links.mjs";

test("remoteMediaUrls: https links to pictures and audio, once each, not file pages", () => {
  const t = `"https://upload.wikimedia.org/wikipedia/commons/1/17/A.jpg" "https://upload.wikimedia.org/wikipedia/commons/1/17/A.jpg"
  "https://commons.wikimedia.org/wiki/File:A.jpg" "./local.png" "https://archive.org/download/x/a_64kb.mp3" "https://example.org/page"`;
  assert.deepEqual(remoteMediaUrls(t), ["https://archive.org/download/x/a_64kb.mp3", "https://upload.wikimedia.org/wikipedia/commons/1/17/A.jpg"]);
});

test("originalCommonsUrl: a thumbnail link, on either host, becomes the original file", () => {
  const want = "https://upload.wikimedia.org/wikipedia/commons/3/3f/Alice_par_John_Tenniel_10.png";
  assert.equal(originalCommonsUrl("https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3f/Alice_par_John_Tenniel_10.png/1280px-Alice_par_John_Tenniel_10.png"), want);
  assert.equal(originalCommonsUrl("https://upload.wikimedia.org/wikipedia/commons/thumb/3/3f/Alice_par_John_Tenniel_10.png/640px-Alice_par_John_Tenniel_10.png"), want);
  assert.equal(originalCommonsUrl(want), want);
  assert.equal(originalCommonsUrl("https://example.org/a.png"), "https://example.org/a.png");
});

test("checkLinks: HEAD each link, falls back to GET when HEAD isn't allowed, and reports failures", async () => {
  const calls = [];
  const fake = async (url, opts) => {
    calls.push(`${opts.method} ${url}`);
    if (url.endsWith("ok.jpg")) return { ok: true, status: 200 };
    if (url.endsWith("head.jpg")) return opts.method === "HEAD" ? { ok: false, status: 405 } : { ok: true, status: 206 };
    if (url.endsWith("gone.jpg")) return { ok: false, status: 404 };
    throw new Error("getaddrinfo ENOTFOUND");
  };
  const r = await checkLinks(["https://a/ok.jpg", "https://a/head.jpg", "https://a/gone.jpg", "https://nohost/x.jpg"], fake, { sleep: async () => {} });
  assert.deepEqual(r.map((x) => [x.url.split("/").pop(), x.ok, x.status]), [["ok.jpg", true, 200], ["head.jpg", true, 206], ["gone.jpg", false, 404], ["x.jpg", false, "ENOTFOUND"]]);
  assert.ok(calls.includes("GET https://a/head.jpg"));
});

test("the app's books have no link to thumb.wikimedia.org", async () => {
  const fs = await import("node:fs");
  for (const f of ["public/assets/books/alice_in_wonderland_full.json", "public/assets/books/pride_and_prejudice_full.json", "src/data/presets.ts"]) {
    assert.ok(!fs.readFileSync(f, "utf8").includes("thumb.wikimedia.org"), f);
  }
});

test("checkLinks: waits and tries again when a site says too many requests (429)", async () => {
  let n = 0;
  const waits = [];
  const fake = async () => (++n < 3 ? { ok: false, status: 429, headers: { get: () => "1" } } : { ok: true, status: 200 });
  const r = await checkLinks(["https://a/x.jpg"], fake, { parallel: 1, pause: 0, sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(r.map((x) => [x.ok, x.status]), [[true, 200]]);
  assert.deepEqual(waits, [1000, 1000]);
  // gives up after 5 tries
  const always = async () => ({ ok: false, status: 429, headers: { get: () => null } });
  const r2 = await checkLinks(["https://a/y.jpg"], always, { parallel: 1, sleep: async () => {} });
  assert.deepEqual([r2[0].ok, r2[0].status], [false, 429]);
});

test("checkCommonsUrls: asks the Commons API once a batch instead of loading each file", async () => {
  const { checkCommonsUrls } = await import("../tools/media-check/links.mjs");
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    return { ok: true, status: 200, json: async () => ({ query: { normalized: [{ from: "File:Thomson-PP01.jpg", to: "File:Thomson-PP01.jpg" }], pages: {
      "1": { title: "File:Thomson-PP01.jpg", imageinfo: [{ url: "https://upload.wikimedia.org/wikipedia/commons/1/17/Thomson-PP01.jpg?utm_source=commons.wikimedia.org" }] },
      "2": { title: "File:Moved.jpg", imageinfo: [{ url: "https://upload.wikimedia.org/wikipedia/commons/a/ab/Moved.jpg" }] },
      "-1": { title: "File:Gone.png", missing: "" },
    } } }) };
  };
  const r = await checkCommonsUrls([
    "https://upload.wikimedia.org/wikipedia/commons/1/17/Thomson-PP01.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/thumb/1/17/Thomson-PP01.jpg/640px-Thomson-PP01.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/9/99/Moved.jpg",
    "https://upload.wikimedia.org/wikipedia/commons/0/00/Gone.png",
  ], fake);
  assert.equal(calls.length, 1);
  assert.deepEqual(r.map((x) => [x.ok, x.status]), [[true, 200], [true, 200], [false, "wrong path"], [false, "missing on Commons"]]);
});
