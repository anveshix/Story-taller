#!/usr/bin/env node
// Usage: node tools/media-check/links-cli.mjs <file>...  -> exit 1 if any remote picture or track doesn't load.
import fs from "node:fs";
import { remoteMediaUrls, checkLinks, checkCommonsUrls, isCommonsUpload } from "./links.mjs";

const urls = [...new Set(process.argv.slice(2).flatMap((p) => remoteMediaUrls(fs.readFileSync(p, "utf8"))))].sort();
const results = [
  ...(await checkCommonsUrls(urls.filter(isCommonsUpload))),
  ...(await checkLinks(urls.filter((u) => !isCommonsUpload(u)))),
];
const bad = results.filter((r) => !r.ok);
for (const r of bad) console.log(`FAIL ${r.status} ${r.url}${r.real ? ` (Commons has ${r.real})` : ""}`);
console.log(`${results.length} remote media links checked, ${bad.length} don't load`);
process.exit(bad.length ? 1 : 0);
