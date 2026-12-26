# Changelog (परिवर्तन सूची)

## v1.5.0 — four books complete (चार पुस्तकें पूरी) (Dec 26, 2026)

### Added
- **The Prophet** (1926 Knopf printing): all 132 scan pages, Kahlil Gibran's own drawings, the
  music bed Meditation Impromptu 01, and Mark F. Smith's LibriVox reading on 97 of 108 text pages.
- **The Hound of the Baskervilles** (1902 Newnes first edition): all 408 scan pages, Sidney Paget's
  pictures, the music bed Lightless Dawn, and Laurie Anne Walden's reading on 353 of 381 text pages.
- **Siddhartha** (Project Gutenberg #2500 translation, no scan of it exists): all 386 pages and 35
  pictures, with Adrian Praetzellis's reading on 384 of 386 pages.
- **Alice** now plays its music bed in the complete edition too.
- Each of these opens from its classic on the shelf; there is one copy of each book.
- Shelf completeness check (C1): `npm run books:shelf` lists, for every book on the shelf, what is
  missing among pages, pictures, music and narration, in `docs/shelf-completeness.md`.
- Link check (C2): the Media licence check also confirms every remote picture and track loads.
- Checks workflow: type check, app tests, pipeline tests and build on every pull request.
- Pipeline: a book's own music bed (from Commons or the repo), books named by their scan, books
  kept as a Project Gutenberg text, extra pictures placed in chapters, and recordings that read one
  long chapter in turn.

### Fixed
- 61 picture links in Alice and Pride and Prejudice pointed to `thumb.wikimedia.org`, which serves
  no images; they now point to the original files.
- The narration step only ever ran for Alice; it now runs for every built book.
- The Prophet's two old tests checked a file that was never in the repo, so the app suite never
  passed; all 112 app tests pass now.

### Changed
- Siddhartha's pictures are re-saved at JPEG quality 82 (21 MB to 11 MB) to fit the 25 MB book limit.

## v1.4.0 — Alice read aloud by a person (Dec 26, 2026)

### Added
- Alice's Adventures in Wonderland plays the LibriVox recording read by Peter Yearsley, page by
  page: 190 of the 228 pages follow the recording, and 8 pages it doesn't read (title, the opening
  poem, contents and two pages it didn't match) use the device voice.
- **Listen (सुनें)** in the reader plays the open page's part of the recording and turns the page.
- Book narration workflow: `stable-ts` (new dependency, approved Dec 26) transcribes each chapter
  on CPU; `cli narrate` times each page and the completeness check reports pages on the device voice.
- Credits screen and NOTICE name LibriVox and Peter Yearsley.

### Changed
- A book rebuild adds the saved narration timings again, so a rebuild doesn't lose them.

## v1.3.0 — whole-app licence audit (Dec 26, 2026)

### Changed
- The Time Machine: three 1950 illustrations by Virgil Finlay and Norman Saunders, which are not
  public domain in India, are replaced by three original drawings for Echoes in Ink.
- Siddhartha: the three CC BY-SA photos now name their photographers, and the pictures made for
  this app say so instead of pointing to Hesse's 1922 book.
- Hugh Thomson's plates are labelled public domain (he died in 1920), not "public domain (US)".
- The reader shows a picture's author and licence under it when its licence asks for that.
- The P&P reader no longer labels every picture as Hugh Thomson's.

### Added
- Credits (श्रेय) screen on the home page; `src/data/credits.ts` is its single list.
- NOTICE lists every outside source, including ideas taken from other claude.ai artifacts.
- THIRD_PARTY_LICENSES.md with the licence texts of the bundled packages (`npm run notices`).
- The media licence check also reads Commons source pages and reports each file's author.

### Versions
- v1.1.0 = Alice finish (merge b48e7c5), v1.2.0 = licence clean-up (merge 24521c0). Git tags
  could not be pushed from the build session; add them with `git tag` when convenient.

## Unreleased — licence/media-cleanup branch (Dec 26, 2026)

### Changed
- LICENSE covers only PP Developers' own work; public-domain books, the Apache-2.0 starter
  code and Creative Commons music are excluded and listed in the new NOTICE file.
- The five classic openings (Pride and Prejudice, Hound, Alice, Time Machine, Tom Sawyer) use
  public-domain plates by Hugh Thomson, Sidney Paget, John Tenniel, True Williams and the
  1895 Heinemann edition, with a credit on each plate, in place of Google's demo pictures.
- Google's demo narration and Lyria music are gone. Openings keep their timings and are read
  by the device voice over credited public-domain, CC0 or CC BY music.
- The export fetcher accepts Wikimedia Commons files instead of Google's demo server.
- `npm test` loads TypeScript through tsx, so the whole test suite runs.

### Added
- NOTICE, LICENSES/Apache-2.0.txt, on-screen music credit with licence link,
  `tools/media-check` with the *Media licence check* workflow, `test/licence.test.mjs`,
  `test/mediaCheck.test.mjs`.

### Removed
- `public/assets/aistudio/stir_91a767ef.txt` and the flock note, copied from someone else's
  Claude artifact.

### Known gaps (not caused by this change)
- The Prophet's full text, plates and music file are missing from the repo, so 2 Prophet tests
  fail on main and on this branch.

## Unreleased — books/alice-finish branch (Dec 26, 2026)

### Added
- Book pipeline (`tools/book-pipeline/`): Wikisource page-by-page fetch, scan-page structure,
  manifest builder, completeness check and CLI; resumable, rate-limit friendly downloads.
- `Book pipeline` GitHub Actions workflow that runs only on `books/**` branches.
- `test/bookCoverage.test.mjs`: fails if any built book skips a page, changes text or lacks a credit.
- Reader: `src/utils/bookLoader.ts` opens complete books from `public/books/`; Alice (1866) on the Bookshelf.
- Spec `docs/specs/book-pipeline.md` and review checklist `docs/review.md`.

### Fixed
- The completeness check now fails when a page's illustration was never downloaded, so a
  half-finished image run can no longer pass (Dec 20 run 5 had 24 of 44 Tenniel pictures).
- Rebuilds keep files added by hand that have a credit entry, such as Alice's Fairytale Waltz.
- Alice (1866) now has all 228 scan pages and all 44 Tenniel illustrations on disk.

### Not yet
- Recorded narration and timing (waits on the aligner decision); music beds; Jungle Book and Premchand.
