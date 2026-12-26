// Stage 3 (build) — Unit C1: shelf-wide completeness check (पूर्णता जाँच).
// For every book on the shelf it lists what is missing among pages, images, music and narration.
const MEDIA = /\.(jpe?g|png|webp|gif|svg|mp3|ogg|m4a)$/i;
const BROKEN_HOSTS = ["thumb.wikimedia.org"];

/** Every `url` value in a JSON tree that points to an image or audio file. */
export function mediaUrls(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => mediaUrls(n, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if ((k === "url" || k === "imageUrl") && typeof v === "string" && MEDIA.test(v.split("?")[0])) out.push(v);
      else if (v && typeof v === "object") mediaUrls(v, out);
    }
  }
  return out;
}

const host = (u) => { try { return new URL(u).host; } catch { return ""; } };
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
/** "./books/x/a.jpg" → "books/x/a.jpg" (path under public/) */
const local = (u) => u.replace(/^\.\//, "").replace(/^\//, "");

function imageGaps(urls, exists) {
  const gaps = [];
  const unique = [...new Set(urls)];
  const broken = unique.filter((u) => BROKEN_HOSTS.includes(host(u)));
  const remote = unique.filter((u) => /^https?:/i.test(u) && !broken.includes(u));
  const missing = unique.filter((u) => !/^https?:/i.test(u) && !exists(local(u)));
  if (broken.length) gaps.push(`images: ${plural(broken.length, "link")} to thumb.wikimedia.org, which doesn't serve images`);
  if (remote.length) gaps.push(`images: ${plural(remote.length, "picture")} linked from another site, not stored in the app`);
  if (missing.length) gaps.push(`images: ${plural(missing.length, "file")} missing`);
  return gaps;
}

/** A book built by tools/book-pipeline (public/books/<id>/). */
export function auditLibraryBook({ meta, chapters, exists }) {
  const root = `books/${meta.id}/`;
  const gaps = [];
  const present = chapters.reduce((n, c) => n + c.pages.length, 0);
  const total = meta.edition?.pages ?? present;
  const pages = { ok: present >= total, present, total };
  if (!pages.ok) gaps.push(`pages: ${total - present} of ${total} pages missing`);

  const files = new Set();
  for (const c of meta.chapters) if (c.plate) files.add(c.plate);
  for (const ch of chapters) for (const p of ch.pages) for (const im of p.images || []) if (im.file) files.add(im.file);
  if (!files.size) gaps.push("images: no pictures");
  const missing = [...files].filter((f) => !exists(root + f));
  if (missing.length) gaps.push(`images: ${plural(missing.length, "file")} missing`);

  if (!meta.music?.url) gaps.push("music: no music bed");
  else if (!/^https?:/i.test(meta.music.url) && !exists(root + local(meta.music.url))) gaps.push("music: file missing");

  const text = chapters.flatMap((c) => c.pages).filter((p) => p.text);
  const narration = { timed: text.filter((p) => p.audio).length, device: text.filter((p) => !p.audio).length };
  if (!meta.narration && !narration.timed) gaps.push("narration: device voice only");
  return { id: meta.id, title: meta.title, kind: "complete edition", pages, narration, gaps };
}

/**
 * A classic from presets.ts with its public/assets/books/*_full.json (or null when that file is missing).
 * musicUsers maps a music url to the ids of every book that uses it.
 */
export function auditClassic({ storybook, full, exists, musicUsers = {} }) {
  const gaps = [];
  let pages = { ok: false };
  if (!full) gaps.push("pages: full book file missing");
  else {
    const n = full.chapters?.length || 0;
    pages = { ok: n >= (full.totalChapters || n), chapters: n, total: full.totalChapters || n };
    if (!pages.ok) gaps.push(`pages: ${n} of ${pages.total} chapters`);
  }

  const isAudio = (u) => /\.(mp3|ogg|m4a)$/i.test(u);
  // pictures of the full book, and of the opening pages and cover the shelf shows first
  const urls = [...mediaUrls(full || {}), ...mediaUrls(storybook.pages || [])].filter((u) => !isAudio(u));
  if (storybook.coverImageUrl) urls.push(storybook.coverImageUrl);
  if (!urls.length) gaps.push("images: no pictures");
  else {
    if (full) {
      const bare = (full.chapters || []).filter((c) => !mediaUrls(c).some((u) => !/\.(mp3|ogg|m4a)$/i.test(u))).length;
      if (bare) gaps.push(`images: ${plural(bare, "chapter")} without a picture`);
    }
    gaps.push(...imageGaps(urls, exists));
  }

  const music = full?.music?.url || storybook.backgroundMusicUrl;
  if (!music) gaps.push("music: no music bed");
  else {
    if (!/^https?:/i.test(music) && !exists(local(music))) gaps.push("music: file missing");
    const others = (musicUsers[music] || []).filter((id) => id !== storybook.id);
    if (others.length) gaps.push(`music: shared with ${others.join(", ")}`);
  }

  const timed = (storybook.pages || []).filter((p) => p.narration).length;
  if (!timed) gaps.push("narration: device voice only");
  return { id: storybook.id, title: storybook.title, kind: "classic reader", pages, narration: { timed }, gaps };
}

/** Markdown report: one row a book, then each book's gaps. */
export function shelfReport(books) {
  const name = (b) => (b.kind ? `${b.title} (${b.kind})` : b.title);
  const rows = books.map((b) => `| ${name(b)} | ${b.gaps.length ? plural(b.gaps.length, "gap") : "✓ complete"} |`);
  const detail = books.filter((b) => b.gaps.length).map((b) => `### ${name(b)}\n\n${b.gaps.map((g) => `- ${g}`).join("\n")}`);
  return [
    "# Shelf completeness (शेल्फ पूर्णता)",
    "",
    "Pages, images, music and narration for every book on the shelf. Built by `npm run books:shelf`.",
    "",
    "| Book | Result |",
    "|---|---|",
    ...rows,
    "",
    ...detail.flatMap((d) => [d, ""]),
  ].join("\n");
}
