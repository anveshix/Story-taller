// Stage 3 (build) — Unit C8: a classic kept as a Project Gutenberg text moves into the book folder
// format (public/books/<id>/), so the completeness check and the narration step work on it too.
import { normalise, sha256 } from "./text.mjs";
import { canonicalText, PIPELINE_VERSION } from "./manifest.mjs";

/** "Aliva Sahoo · CC BY-SA 4.0 · Wikimedia Commons" → "CC BY-SA 4.0" */
export function licenceOf(attribution) {
  const a = String(attribution || "");
  const cc = a.match(/CC\s?(?:BY(?:-[A-Z]{2})*|0)(?:\s\d\.\d)?/i);
  if (cc) return cc[0].toUpperCase().replace(/^CC(?=\S)/, "CC ");
  if (/public domain/i.test(a)) return "Public domain";
  return "Original work";
}

const SMALL = new Set(["a", "an", "and", "of", "the", "with", "by", "in", "on", "to"]);
/** "CHAPTER I · THE SON OF THE BRAHMAN" → "The Son of the Brahman" */
export function chapterTitle(t) {
  const words = String(t).replace(/^CHAPTER\s+[IVXLC\d]+\s*[·.:-]\s*/i, "").toLowerCase().split(/\s+/).filter(Boolean);
  return words.map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

export function importFullBook({ source, full }) {
  const prefix = `./books/${source.id}/`;
  const rel = (url) => {
    if (!String(url).startsWith(prefix)) throw new Error(`importFullBook: ${url} is not in public/books/${source.id}/`);
    return String(url).slice(prefix.length);
  };
  const credits = new Map();
  const credit = (path, info, fallbackLicence) => {
    if (credits.has(path)) return;
    credits.set(path, {
      path,
      source: info.sourceUrl || "",
      license: info.license || fallbackLicence || licenceOf(info.attribution),
      licenseUrl: "",
      author: String(info.attribution || "").split(/\s·\s|,\s/)[0].trim(),
      basis: info.attribution || "",
    });
  };

  let seq = 0;
  const chapterFiles = {};
  const chapters = [];
  for (const ch of full.chapters) {
    const n = ch.chapterNumber;
    const title = chapterTitle(ch.chapterTitle || `Chapter ${n}`);
    const pages = ch.pages.map((p, k) => {
      seq++;
      const ill = p.illustration || (k === 0 ? ch.illustration : null);
      const images = [];
      if (ill?.url) {
        const src = rel(ill.url);
        credit(src, ill);
        images.push({ src, alt: ill.alt || "", caption: ill.title || "", credit: src });
      }
      return { seq, printed: String(seq), kind: "text", quality: null, text: (p.paragraphs || []).join("\n\n"), images };
    });
    const file = `chapters/${String(n).padStart(2, "0")}.json`;
    chapterFiles[file] = { chapter: n, title, pages };
    chapters.push({ n, title, file, firstSeq: pages[0].seq, lastSeq: pages[pages.length - 1].seq, pageCount: pages.length, plate: pages.flatMap((p) => p.images)[0]?.src || null });
  }

  let music = null;
  if (full.music?.url) {
    const url = rel(full.music.url);
    credit(url, full.music, full.music.license);
    const [title, rest = ""] = String(full.music.attribution || "").split(/\s—\s/);
    music = { url, title: title.trim(), artist: rest.split(/\s·\s/)[0].trim(), license: full.music.license || licenceOf(full.music.attribution), licenseUrl: "", source: full.music.sourceUrl || "", loop: full.music.loop ?? true, duckVolume: full.music.duckVolume ?? 0.2 };
  }

  const allPages = Object.values(chapterFiles).flatMap((c) => c.pages);
  const canonical = normalise(canonicalText(allPages));
  const book = {
    id: source.id, title: source.title, author: source.author, illustrator: source.illustrator || "", lang: source.lang || "en", year: source.year || "",
    edition: { label: source.edition || "", scan: "", scanUrl: source.from?.gutenberg || "", pages: seq },
    pagination: "reader",
    textSha256: sha256(canonical), charCount: canonical.length, wordCount: canonical ? canonical.split(" ").length : 0,
    chapters, narration: null, music, credits: "credits.json", pipeline: PIPELINE_VERSION,
  };
  const creditsJson = {
    book: source.id,
    text: { source: source.from?.gutenberg || "", scan: "", license: "Public domain (text)", basis: source.licence || {} },
    files: [...credits.values()],
  };
  return { book, chapterFiles, credits: creditsJson };
}
