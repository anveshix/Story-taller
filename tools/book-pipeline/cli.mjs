#!/usr/bin/env node
// Stage 3 (build) — Unit 4c: command line. Usage:
//   node tools/book-pipeline/cli.mjs build <book-id>    fetch from Wikisource, write public/books/<id>/, verify
//   node tools/book-pipeline/cli.mjs verify [<book-id>] re-check one book or every book on disk
//   node tools/book-pipeline/cli.mjs narrate <book-id>  add page timings from cached transcripts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWikisourceClient } from "./lib/wikisource.mjs";
import { runBuild, runVerify, runNarrate, runImport } from "./lib/pipeline.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const booksDir = path.join(root, "public/books");
const [cmd, id] = process.argv.slice(2);

function show(name, r) {
  console.log(`${name}: ${r.errors.length ? "FAIL" : "PASS"} · ${r.stats.pages} pages · ${r.errors.length} errors · ${r.warnings.length} warnings`);
  for (const e of r.errors) console.log(`  ERROR ${e}`);
  for (const w of r.warnings) console.log(`  warn  ${w}`);
}

if (cmd === "build" && id) {
  const source = JSON.parse(fs.readFileSync(path.join(here, "sources", `${id}.json`), "utf8"));
  if (source.from?.fullJson) {
    // Unit C8: no scan of this text exists; the book folder is made from its Project Gutenberg file.
    const result = runImport({ source: { ...source, from: { ...source.from, fullJson: path.join(root, source.from.fullJson) } }, outDir: path.join(booksDir, id), log: (m) => console.log(m) });
    show(id, result);
    process.exit(result.errors.length ? 1 : 0);
  }
  const client = createWikisourceClient({ site: source.wikisource.site, log: (m) => console.log(m) });
  const commons = createWikisourceClient({ site: "commons.wikimedia.org", log: (m) => console.log(m) });
  const result = await runBuild({ source, client, commons, outDir: path.join(booksDir, id), log: (m) => console.log(m) });
  show(id, result);
  process.exit(result.errors.length ? 1 : 0);
} else if (cmd === "narrate" && id) {
  // Unit 5a: page timings from cached stable-ts transcripts (tools/book-pipeline/cache/<id>/).
  const source = JSON.parse(fs.readFileSync(path.join(here, "sources", `${id}.json`), "utf8"));
  const res = runNarrate({ source, outDir: path.join(booksDir, id), cacheDir: path.join(here, "cache", id), log: (m) => console.log(m) });
  show(id, res.result);
  process.exit(res.result.errors.length ? 1 : 0);
} else if (cmd === "verify") {
  const ids = id ? [id] : fs.existsSync(booksDir) ? fs.readdirSync(booksDir) : [];
  let failed = 0;
  for (const b of ids) {
    const r = runVerify(path.join(booksDir, b), { writeReport: true });
    show(b, r);
    if (r.errors.length) failed++;
  }
  process.exit(failed ? 1 : 0);
} else {
  console.log("usage: cli.mjs build <book-id> | narrate <book-id> | verify [<book-id>]");
  process.exit(2);
}
