// Stage 3 (build) — Unit 4b: opens complete public-domain books (public/books/<id>/) in the reader.
// Spec: docs/specs/book-pipeline.md §4.4. Every original page becomes one reader page.
import type { Storybook, StorybookPage, DialogueLine } from "../types";
import type { ShelfBook } from "../data/bookshelf";

export interface LibraryBookEntry {
  id: string;
  title: string;
  author: string;
  year: string;
  pages: number;
  coverId: string;
  summary: string;
  /** Unit C9: the classic on the shelf that opens this complete edition (presets.ts id). */
  classicId?: string;
}

/** Books built by tools/book-pipeline and committed under public/books/. */
export const LIBRARY_BOOKS: LibraryBookEntry[] = [
  {
    id: "alice-1866",
    title: "Alice's Adventures in Wonderland",
    author: "Lewis Carroll",
    year: "1866",
    pages: 228,
    coverId: "rose",
    summary: "The complete 1866 Macmillan edition, page by page, with all of John Tenniel's illustrations.",
    classicId: "03_alice_in_wonderland",
  },
  {
    id: "the-prophet-1926",
    title: "The Prophet",
    author: "Kahlil Gibran",
    year: "1923",
    pages: 132,
    coverId: "rose",
    summary: "The complete Knopf edition, page by page, with Kahlil Gibran's own twelve drawings.",
    classicId: "06_the_prophet",
  },
  {
    id: "hound-1902",
    title: "The Hound of the Baskervilles",
    author: "Arthur Conan Doyle",
    year: "1902",
    pages: 408,
    coverId: "rose",
    summary: "The complete 1902 Newnes first edition, page by page, with Sidney Paget's illustrations.",
    classicId: "02_hound_of_the_baskervilles",
  },
  {
    id: "siddhartha-1922",
    title: "Siddhartha",
    author: "Hermann Hesse",
    year: "1922",
    pages: 386,
    coverId: "rose",
    summary: "The complete free English translation (Project Gutenberg #2500), read aloud by Adrian Praetzellis.",
    classicId: "07_siddhartha",
  },
];

export interface LibraryChapterMeta {
  n: number;
  title: string;
  file: string;
  firstSeq: number;
  lastSeq: number;
  pageCount: number;
  plate: string | null;
}

export interface LibraryBookMeta {
  id: string;
  title: string;
  author: string;
  illustrator?: string;
  lang?: string;
  year?: string;
  edition: { label: string; scan: string; pages: number; scanUrl?: string };
  chapters: LibraryChapterMeta[];
  narration?: { kind: string; reader?: string; project?: string; recordings: Record<string, string> };
  music?: { url: string; title: string; artist: string; license: string; licenseUrl?: string; source?: string; loop?: boolean; duckVolume?: number } | null;
}

export interface LibraryImage {
  src: string;
  alt: string;
  caption: string;
}

export interface LibraryPage {
  seq: number;
  printed: string;
  kind: "text" | "plate" | "blank" | "front" | "back" | "missing";
  text: string;
  images: LibraryImage[];
  audio?: { rec?: string; start: number; end: number; conf?: number };
  voice?: "device";
}

export interface LibraryChapter {
  chapter: number;
  title: string;
  pages: LibraryPage[];
}

export function libraryShelfBooks(): ShelfBook[] {
  return LIBRARY_BOOKS.map((b) => ({
    id: `library-${b.id}`,
    title: b.title,
    author: b.author,
    pages: b.pages,
    category: "classic",
    status: "to-read",
    rating: 5,
    review: "",
    coverId: b.coverId,
    summary: b.summary,
    numberLabel: "Complete",
    tier: "Public-domain edition",
    evidence: `${b.pages} pages · complete edition`,
    durability: 5,
    year: b.year,
    libraryBookId: b.id,
  }));
}

function narratorLines(text: string): DialogueLine[] {
  return text
    .split(/\n{2,}/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => ({
      speaker: "narrator",
      speakerLabel: "NARRATOR",
      voiceRoleLabel: "Literary Narration",
      isDialogue: false,
      voiceName: "Kore",
      text: t,
    }));
}

export function pageToStorybookPage(
  page: LibraryPage,
  chapter: Pick<LibraryChapterMeta, "title">,
  baseUrl: string,
  chapterPlate: string | null,
  recordings: Record<string, string> = {},
): StorybookPage {
  const own = page.images[0];
  const imageSrc = own?.src || (page.kind === "blank" ? null : chapterPlate);
  const label = page.kind === "plate" ? "PLATE" : `PAGE ${page.printed || page.seq}`;
  return {
    pageNumber: page.seq,
    folioLabel: label,
    sceneLabel: label,
    chapterTitle: chapter.title,
    narrativeText: page.text,
    dialogueLines: narratorLines(page.text),
    plates: page.images.length
      ? page.images.map((img, i) => ({
          plateNumberRoman: String(i + 1),
          title: img.caption || img.alt,
          illustrationPrompt: img.alt,
          imageUrl: baseUrl + img.src,
        }))
      : undefined,
    illustrationPrompt: own?.alt || "",
    imageCaption: own?.caption || (page.kind === "blank" ? "Blank page in the original edition" : ""),
    imageUrl: imageSrc ? baseUrl + imageSrc : undefined,
    narration:
      page.audio?.rec && recordings[page.audio.rec]
        ? { url: recordings[page.audio.rec], start: page.audio.start, end: page.audio.end }
        : undefined,
  };
}

export function bookToStorybook(meta: LibraryBookMeta, chapters: LibraryChapter[], baseUrl: string): Storybook {
  const byN = new Map(meta.chapters.map((c) => [c.n, c]));
  const pages = chapters
    .flatMap((ch) => {
      const cm = byN.get(ch.chapter) || { title: ch.title, plate: null };
      return ch.pages.map((p) => pageToStorybookPage(p, cm, baseUrl, cm.plate, meta.narration?.recordings));
    })
    .sort((a, b) => a.pageNumber - b.pageNumber);
  const cover = meta.chapters.find((c) => c.plate)?.plate;
  return {
    id: `library-${meta.id}`,
    title: meta.title,
    subtitle: meta.edition.label,
    author: meta.author,
    year: meta.year,
    bookHeaderLeft: `${meta.title.toUpperCase()} · ${meta.author.toUpperCase()}`,
    genreFooterLeft: "COMPLETE PUBLIC-DOMAIN EDITION",
    settingFooterRight: `${meta.edition.pages} PAGES`,
    sourceType: "classic-adaptation",
    visualStyle: meta.illustrator ? `Original illustrations by ${meta.illustrator}` : "Original edition",
    mood: "",
    musicPrompt: meta.music?.title || "",
    // Unit C3a: the book's own music bed (CC BY music is credited next to the MUSIC button).
    backgroundMusicUrl: meta.music?.url ? baseUrl + meta.music.url : undefined,
    musicAttribution: meta.music
      ? `${meta.music.title} — ${meta.music.artist} · ${meta.music.license} · Wikimedia Commons`
      : undefined,
    musicDuckVolume: meta.music?.duckVolume,
    coverImagePrompt: meta.title,
    coverImageUrl: cover ? baseUrl + cover : undefined,
    narrationCredit: meta.narration?.reader
      ? `Read by ${meta.narration.reader} · LibriVox · public domain`
      : undefined,
    modelsUsed: {
      orchestrator: "tools/book-pipeline",
      cli: "node tools/book-pipeline/cli.mjs",
      writer: "Original text (Wikisource, page by page)",
      illustrator: meta.illustrator || "Original edition",
      narrator: meta.narration?.reader ? `${meta.narration.reader} (LibriVox)` : "Browser voice",
      composer: meta.music ? `${meta.music.title} — ${meta.music.artist}` : "None",
    },
    characters: [
      { id: "narrator", name: "Narrator", role: "Literary Narration", description: "Reader", voiceName: "Kore", voiceStyle: "calm, clear" },
    ],
    pages,
  };
}

async function getJson(url: string, fetchImpl: typeof fetch): Promise<any> {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  return res.json();
}

export async function loadLibraryBook(
  id: string,
  { fetchImpl = globalThis.fetch, base = "./" }: { fetchImpl?: typeof fetch; base?: string } = {},
): Promise<Storybook> {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Unknown book id: ${id}`);
  const root = `${base}books/${id}/`;
  const meta: LibraryBookMeta = await getJson(`${root}book.json`, fetchImpl);
  const chapters: LibraryChapter[] = [];
  for (const c of meta.chapters) chapters.push(await getJson(root + c.file, fetchImpl));
  return bookToStorybook(meta, chapters, root);
}
