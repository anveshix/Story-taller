// Stage 3 (build) — Unit 4b: fetch -> split -> build -> verify, writing public/books/<id>/.
import fs from "node:fs";
import path from "node:path";
import { planChapters, parsePagelist, buildPages } from "./structure.mjs";
import { buildBook, canonicalText } from "./manifest.mjs";
import { importFullBook } from "./importFull.mjs";
import { verifyBook, coverageReport } from "./verify.mjs";
import { normalise, sha256 } from "./text.mjs";
import { applyNarration } from "./narration.mjs";

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

function readTree(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out.push(path.relative(dir, full).split(path.sep).join("/"));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

export function readBookDir(dir) {
  const files = readTree(dir).map((p) => ({ path: p, bytes: fs.statSync(path.join(dir, p)).size }));
  const read = (p) => JSON.parse(fs.readFileSync(path.join(dir, p), "utf8"));
  const book = read("book.json");
  const chapters = book.chapters.map((c) => read(c.file));
  const credits = read(book.credits || "credits.json");
  return { book, chapters, credits, files };
}

export function runVerify(dir, { writeReport = false } = {}) {
  const { book, chapters, credits, files } = readBookDir(dir);
  const result = verifyBook({ book, chapters, credits, files: files.filter((f) => f.path !== "coverage-report.md") });
  if (writeReport) fs.writeFileSync(path.join(dir, "coverage-report.md"), coverageReport(book, result));
  return result;
}

const sleep = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** GET with polite pacing and back-off on 429/503 (upload.wikimedia.org rate-limits bursts). */
export async function politeGet(fetchImpl, url, { tries = 6, baseMs = 3000, delayMs = 1000, timeoutMs = 60000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetchImpl(url, { headers: { "User-Agent": "book-pipeline/1.0 (static site build)" }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      res = { ok: false, status: 0, error: err };
    }
    if ((res.status === 429 || res.status === 503 || res.status === 0) && attempt < tries) {
      const after = Number(res.headers?.get?.("retry-after"));
      await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : baseMs * 2 ** (attempt - 1));
      continue;
    }
    await sleep(delayMs);
    return res;
  }
}

/** Credit entries from the previous credits.json for files the pipeline doesn't make, still on disk. */
function handAddedCredits(outDir, pipelineFiles) {
  let prev;
  try {
    prev = JSON.parse(fs.readFileSync(path.join(outDir, "credits.json"), "utf8"));
  } catch {
    return [];
  }
  return (prev.files || []).filter(
    (f) => f?.path && !pipelineFiles.has(f.path) && !f.path.startsWith("img/") && fs.existsSync(path.join(outDir, f.path)),
  );
}

/** "Dark Walk (ISRC USUAN1100123).mp3" → "Dark Walk" */
export function musicTitleFromFile(name) {
  return String(name).replace(/\s*\(ISRC[^)]*\)/i, "").replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ").trim();
}

export async function runBuild({ source, client, commons = client, outDir, fetchImpl = globalThis.fetch, log = () => {}, download = {} }) {
  // Unit C3a: a music bed named by a Commons search is resolved to its file name first.
  if (source.music?.search && !source.music.commons) {
    // One search, or several in order of preference: the first that finds a file wins.
    const tries = [].concat(source.music.search);
    let name = null;
    for (const t of tries) if (!name) name = await commons.findFile(t.query, t.match);
    if (!name) throw new Error(`No Commons file matches the music search "${tries.map((t) => t.query).join('" or "')}"`);
    log(`Music: ${name}`);
    // An unnamed track takes its title from the file: "Dark Walk (ISRC USUAN1100123).mp3" → "Dark Walk".
    const title = source.music.title || musicTitleFromFile(name);
    source = { ...source, music: { ...source.music, commons: name, title } };
  }
  if (!source.wikisource.title && source.wikisource.index) {
    const title = await client.workForIndex(source.wikisource.index);
    if (!title) throw new Error(`No Wikisource page transcludes ${source.wikisource.index}`);
    source = { ...source, wikisource: { ...source.wikisource, title } };
  }
  log(`Reading chapter pages of "${source.wikisource.title}"`);
  const subpages = await client.chapterPages(source.wikisource.title);
  const plan = planChapters(subpages);
  log(`Scan: ${plan.index} · ${plan.chapters.length} chapters`);

  const { pages: pageCount, scanUrl } = await client.pageCount(plan.index);
  const indexText = await client.wikitext(`Index:${plan.index}`);
  const labels = parsePagelist(indexText, pageCount);
  log(`Fetching ${pageCount} scan pages`);
  const fetched = await client.fetchPages(plan.index, pageCount);
  const pages = buildPages({ pageCount, chapters: plan.chapters, fetched, labels });
  const sourceSha = sha256(normalise(canonicalText(pages)));

  const files = pages.flatMap((p) => p.images.map((i) => i.file));
  if (source.music?.commons) files.push(source.music.commons); // Unit C3a
  const imageInfo = files.length ? await client.imageInfo(files) : new Map();
  const { book, chapterFiles, credits, downloads } = buildBook({ source, plan, pageCount, pages, imageInfo, scanUrl });

  // Fresh JSON every run; keep already-downloaded images so a re-run resumes
  // (Wikimedia paces downloads; a run that stops early is continued by the next one).
  // Unit 4d: also keep files added by hand (a music bed, say) that carry a credit entry.
  const keep = new Set(downloads.map((d) => d.path));
  fs.mkdirSync(outDir, { recursive: true });
  for (const extra of handAddedCredits(outDir, keep)) {
    keep.add(extra.path);
    credits.files.push(extra);
  }
  for (const f of readTree(outDir)) if (!keep.has(f)) fs.rmSync(path.join(outDir, f));
  writeJson(path.join(outDir, "book.json"), book);
  for (const [p, data] of Object.entries(chapterFiles)) writeJson(path.join(outDir, p), data);
  writeJson(path.join(outDir, "credits.json"), credits);

  let fetchedCount = 0;
  for (const d of downloads) {
    if (fs.existsSync(path.join(outDir, d.path))) continue;
    fetchedCount++;
    const res = await politeGet(fetchImpl, d.url, download);
    if (!res.ok) throw new Error(`Image download failed (${res.status || res.error?.message}): ${d.url}`);
    const target = path.join(outDir, d.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(await res.arrayBuffer()));
    if (fetchedCount % 10 === 0) log(`  ${fetchedCount} images downloaded`);
  }

  log(`Images: ${downloads.length} total, ${fetchedCount} downloaded this run`);
  const { book: b2, chapters, credits: c2, files: onDisk } = readBookDir(outDir);
  const result = verifyBook({ book: b2, chapters, credits: c2, files: onDisk, sourceSha });
  fs.writeFileSync(path.join(outDir, "coverage-report.md"), coverageReport(b2, result));
  log(`Verify: ${result.errors.length} errors, ${result.warnings.length} warnings`);
  return result;
}

/**
 * Unit C8: a book kept as a Project Gutenberg text (source.from.fullJson) is written into its
 * book folder from that file, then checked. Pictures and music already in the folder stay.
 */
export function runImport({ source, outDir, log = () => {} }) {
  const full = JSON.parse(fs.readFileSync(source.from.fullJson, "utf8"));
  const { book, chapterFiles, credits } = importFullBook({ source, full });
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of readTree(outDir)) if (/^chapters\//.test(f)) fs.rmSync(path.join(outDir, f));
  writeJson(path.join(outDir, "book.json"), book);
  for (const [p, data] of Object.entries(chapterFiles)) writeJson(path.join(outDir, p), data);
  writeJson(path.join(outDir, "credits.json"), credits);
  log(`Imported ${book.edition.pages} pages in ${book.chapters.length} chapters from ${source.from.fullJson}`);
  return runVerify(outDir, { writeReport: true });
}

/**
 * Unit 5a: add narration timings from cached transcripts (cacheDir/words-<rec>.json, made by
 * align/transcribe.py in CI). Rewrites book.json and the chapter files, then verifies.
 */
export function runNarrate({ source, outDir, cacheDir, log = () => {} }) {
  if (!source.narration) throw new Error("source has no narration block");
  const { book, chapters } = readBookDir(outDir);
  const transcripts = {};
  for (const r of source.narration.recordings) {
    const f = path.join(cacheDir, `words-${r.id}.json`);
    transcripts[r.id] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  }
  const res = applyNarration({ book, chapters, narration: source.narration, transcripts });
  writeJson(path.join(outDir, "book.json"), book);
  book.chapters.forEach((c, i) => writeJson(path.join(outDir, c.file), chapters[i]));
  log(`Narration: ${res.narrated} pages timed; recordings not yet transcribed: ${res.missing.join(", ") || "none"}`);
  const result = runVerify(outDir, { writeReport: true });
  return { ...res, result };
}
