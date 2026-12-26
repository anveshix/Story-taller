// Stage 3 (build) — Unit C1: run the completeness check over every book on the shelf.
// Usage: npm run books:shelf  (writes docs/shelf-completeness.md)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditLibraryBook, auditClassic, shelfReport } from "../tools/book-pipeline/lib/shelfAudit.mjs";
import { ALL_CLASSIC_STORYBOOKS } from "../src/data/presets.ts";
import { FULL_BOOK_URLS } from "../src/data/fullBookLoader.ts";
import { LIBRARY_BOOKS } from "../src/utils/bookLoader.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public");
const exists = (p) => fs.existsSync(path.join(pub, p));
const readJson = (p) => (exists(p) ? JSON.parse(fs.readFileSync(path.join(pub, p), "utf8")) : null);

export function runShelfAudit() {
  const books = [];
  for (const b of LIBRARY_BOOKS) {
    const meta = readJson(`books/${b.id}/book.json`);
    if (!meta) { books.push({ id: b.id, title: b.title, gaps: ["pages: book folder missing"] }); continue; }
    const chapters = meta.chapters.map((c) => readJson(`books/${b.id}/${c.file}`)).filter(Boolean);
    books.push(auditLibraryBook({ meta, chapters, exists }));
  }
  const fulls = new Map(ALL_CLASSIC_STORYBOOKS.map((s) => [s.id, FULL_BOOK_URLS[s.id] ? readJson(FULL_BOOK_URLS[s.id].replace(/^\.\//, "")) : null]));
  // Unit C9: a classic that opens its complete edition is checked through that edition above.
  const opensComplete = new Set(LIBRARY_BOOKS.map((b) => b.classicId).filter(Boolean));
  const musicUsers = {};
  for (const s of ALL_CLASSIC_STORYBOOKS) {
    if (opensComplete.has(s.id)) continue;
    const m = fulls.get(s.id)?.music?.url || s.backgroundMusicUrl;
    if (m) (musicUsers[m] ||= []).push(s.id);
  }
  for (const s of ALL_CLASSIC_STORYBOOKS) {
    if (opensComplete.has(s.id)) continue;
    books.push(auditClassic({ storybook: s, full: fulls.get(s.id), exists, musicUsers }));
  }
  return books;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const books = runShelfAudit();
  fs.writeFileSync(path.join(root, "docs/shelf-completeness.md"), shelfReport(books));
  for (const b of books) console.log(`${b.gaps.length ? "✗" : "✓"} ${b.title}${b.gaps.length ? ": " + b.gaps.join("; ") : ""}`);
}
