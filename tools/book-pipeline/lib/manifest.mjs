// Stage 3 (build) — Unit 3a: turns fetched pages into the static book files (spec §4.3).
import { normalise, sha256 } from "./text.mjs";

export const PIPELINE_VERSION = "1";

export function imageName(seq, k, file) {
  const m = /\.([a-z0-9]{2,5})$/i.exec(String(file));
  const ext = m ? m[1].toLowerCase() : "jpg";
  return `img/p${String(seq).padStart(4, "0")}-${k + 1}.${ext}`;
}

export function canonicalText(pages) {
  return pages.map((p) => (p.text || "").trim()).filter(Boolean).join("\n\n");
}

function wikiUrl(site, title) {
  return `https://${site}/wiki/${encodeURIComponent(String(title).replace(/ /g, "_")).replace(/%2F/g, "/").replace(/%3A/g, ":").replace(/%28/g, "(").replace(/%29/g, ")").replace(/%27/g, "'")}`;
}

/**
 * input: { source, plan, pageCount, pages, imageInfo: Map(file -> {thumbUrl, descriptionUrl, license, licenseUrl, artist}), scanUrl }
 * output: { book, chapterFiles: {path: json}, credits, downloads: [{url, path}] }
 */
export function buildBook({ source, plan, pageCount, pages, imageInfo, scanUrl }) {
  const site = source.wikisource?.site || "en.wikisource.org";
  // A work kept on one Wikisource page (The Prophet) is one chapter: name it after the book.
  const single = plan.chapters.length === 1 && plan.chapters[0].title === "Opening pages";
  const chapterTitles = new Map(plan.chapters.map((c) => [c.n, single ? source.title : c.title]));
  const lastN = plan.chapters.length + 1;
  const downloads = [];
  const creditFiles = [];
  const seen = new Map();

  const pagesOut = pages.map((p) => {
    const images = (p.images || []).map((img, k) => {
      const info = imageInfo.get(img.file);
      if (!info || !info.license) throw new Error(`buildBook: no licence for ${img.file}`);
      let src = seen.get(img.file);
      if (!src) {
        src = imageName(p.seq, k, img.file);
        seen.set(img.file, src);
        downloads.push({ url: info.thumbUrl, path: src });
        creditFiles.push({
          path: src,
          source: info.descriptionUrl,
          license: info.license,
          licenseUrl: info.licenseUrl || "",
          author: info.artist || source.illustrator || "",
          basis: source.licence?.images || "Original illustration of this public-domain edition",
        });
      }
      return {
        src,
        alt: img.caption || `Illustration on page ${p.printed || p.seq}`,
        caption: img.caption || "",
        credit: src,
      };
    });
    return { seq: p.seq, printed: p.printed, kind: p.kind, chapter: p.chapter, quality: p.quality, text: p.text, images };
  });

  const groups = new Map();
  for (const p of pagesOut) {
    if (!groups.has(p.chapter)) groups.set(p.chapter, []);
    groups.get(p.chapter).push(p);
  }

  const chapterFiles = {};
  const chapters = [];
  for (const n of [...groups.keys()].sort((a, b) => a - b)) {
    const list = groups.get(n);
    const title = n === 0 ? "Front matter" : n === lastN ? "End matter" : chapterTitles.get(n) || `Chapter ${n}`;
    const file = `chapters/${String(n).padStart(2, "0")}.json`;
    const plate = list.flatMap((p) => p.images)[0]?.src || null;
    chapterFiles[file] = {
      chapter: n,
      title,
      pages: list.map(({ chapter, ...rest }) => rest),
    };
    chapters.push({
      n,
      title,
      file,
      firstSeq: list[0].seq,
      lastSeq: list[list.length - 1].seq,
      pageCount: list.length,
      plate,
    });
  }

  // Unit C3a: the book's own music bed, from Commons (public domain, CC0 or CC BY only).
  let music = null;
  if (source.music) {
    const m = source.music;
    const info = imageInfo.get(m.commons) || imageInfo.get(String(m.commons).replace(/ /g, "_"));
    if (!info || !info.license) throw new Error(`buildBook: no licence for music ${m.commons}`);
    if (/BY-SA|\bNC\b|-NC|\bND\b|-ND/i.test(info.license)) {
      throw new Error(`buildBook: music ${m.commons} is ${info.license}, not public domain, CC0 or CC BY`);
    }
    downloads.push({ url: info.url || info.thumbUrl, path: m.file });
    creditFiles.push({
      path: m.file,
      source: info.descriptionUrl,
      license: info.license,
      licenseUrl: info.licenseUrl || "",
      author: m.artist || info.artist || "",
      basis: `Music bed "${m.title}", licensed ${info.license} via Wikimedia Commons`,
    });
    music = {
      url: m.file,
      title: m.title,
      artist: m.artist || info.artist || "",
      license: info.license,
      licenseUrl: info.licenseUrl || "",
      source: info.descriptionUrl,
      loop: m.loop ?? true,
      duckVolume: m.duckVolume ?? 0.2,
    };
  }

  const canonical = normalise(canonicalText(pages));
  const book = {
    id: source.id,
    title: source.title,
    author: source.author,
    illustrator: source.illustrator || "",
    lang: source.lang || "en",
    year: source.year || "",
    edition: {
      label: source.edition || "",
      scan: plan.index,
      scanUrl: scanUrl || "",
      pages: pageCount,
    },
    pagination: "original",
    textSha256: sha256(canonical),
    charCount: canonical.length,
    wordCount: canonical ? canonical.split(" ").length : 0,
    chapters,
    narration: null,
    music,
    credits: "credits.json",
    pipeline: PIPELINE_VERSION,
  };

  const credits = {
    book: source.id,
    text: {
      source: wikiUrl(site, source.wikisource?.title || source.title),
      scan: plan.index,
      license: "Public domain (text); Wikisource transcription",
      basis: source.licence || {},
    },
    files: creditFiles,
  };

  return { book, chapterFiles, credits, downloads };
}
