// Stage 4 — Unit C1: shelf-wide completeness check (पूर्णता जाँच).
// KNOWN_GAPS is what is still missing, book by book (docs/specs/complete-books.md).
// Each unit that fixes a gap removes its line here. The test fails if a new gap appears,
// or if a gap is fixed and still listed, so the list stays true.
import test from "node:test";
import assert from "node:assert/strict";
import { runShelfAudit } from "../scripts/shelf-audit.mjs";

const KNOWN_GAPS = [
  "alice-1866 · music: no music bed",
  "01_pride_and_prejudice · images: 35 pictures linked from another site, not stored in the app",
  "01_pride_and_prejudice · narration: device voice only",
  "02_hound_of_the_baskervilles · images: 15 chapters without a picture",
  "02_hound_of_the_baskervilles · images: 1 picture linked from another site, not stored in the app",
  "02_hound_of_the_baskervilles · music: shared with 04_the_time_machine",
  "02_hound_of_the_baskervilles · narration: device voice only",
  "03_alice_in_wonderland · images: 41 pictures linked from another site, not stored in the app",
  "03_alice_in_wonderland · narration: device voice only",
  "04_the_time_machine · music: shared with 02_hound_of_the_baskervilles",
  "04_the_time_machine · narration: device voice only",
  "05_tom_sawyer · images: 36 pictures linked from another site, not stored in the app",
  "05_tom_sawyer · narration: device voice only",
  "06_the_prophet · pages: full book file missing",
  "06_the_prophet · images: 4 files missing",
  "06_the_prophet · music: file missing",
  "06_the_prophet · narration: device voice only",
  "07_siddhartha · narration: device voice only"
];

test("every gap on the shelf is a known one, and every known gap is still real", () => {
  const actual = runShelfAudit().flatMap((b) => b.gaps.map((g) => `${b.id} · ${g}`));
  const added = actual.filter((g) => !KNOWN_GAPS.includes(g));
  const fixed = KNOWN_GAPS.filter((g) => !actual.includes(g));
  assert.deepEqual(added, [], "new gaps (something became incomplete)");
  assert.deepEqual(fixed, [], "fixed gaps still listed in KNOWN_GAPS (remove them)");
});

test("the shelf check covers every book on the shelf", () => {
  const books = runShelfAudit();
  assert.ok(books.length >= 8);
  assert.ok(books.some((b) => b.id === "alice-1866"));
});
