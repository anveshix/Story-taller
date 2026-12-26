// Stage 3 (build) — fix R1: complete public-domain books (public/books/<id>/) on the shelf.
import type { Storybook } from "../types";
import { buildInitialShelfBooks, resolveShelfBookStorybook, type ShelfBook } from "../data/bookshelf";
import { LIBRARY_BOOKS, libraryShelfBooks, loadLibraryBook } from "./bookLoader";

/**
 * The classics plus every complete book built by tools/book-pipeline. Unit C9: a classic that has
 * a complete edition opens it (all pages, pictures, music and narration); no second copy is shown.
 */
export function initialShelfBooks(classics: Storybook[]): ShelfBook[] {
  const byClassic = new Map(LIBRARY_BOOKS.filter((b) => b.classicId).map((b) => [b.classicId as string, b]));
  const shelf = buildInitialShelfBooks(classics).map((b) => {
    const lib = b.classicBookId ? byClassic.get(b.classicBookId) : undefined;
    return lib ? { ...b, libraryBookId: lib.id, pages: lib.pages, evidence: `${lib.pages} pages · complete edition` } : b;
  });
  const merged = new Set(shelf.map((b) => b.libraryBookId).filter(Boolean));
  const ids = new Set(shelf.map((b) => b.id));
  for (const b of libraryShelfBooks()) if (!ids.has(b.id) && !merged.has(b.libraryBookId)) shelf.push(b);
  return shelf;
}

/** What to open for a shelf book: a complete book loads page by page; others resolve as before. */
export async function openShelfBook(
  book: ShelfBook,
  library: Storybook[],
  load: (id: string) => Promise<Storybook> = (id) => loadLibraryBook(id),
): Promise<{ storybook: Storybook; titleCard: boolean }> {
  if (book.libraryBookId) return { storybook: await load(book.libraryBookId), titleCard: false };
  return {
    storybook: resolveShelfBookStorybook(book, library),
    titleCard: book.category === "classic" && Boolean(book.classicBookId),
  };
}
