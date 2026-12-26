// Stage 4 — Unit C1: shelf-wide completeness check (पूर्णता जाँच).
// KNOWN_GAPS is what is still missing, book by book (docs/specs/complete-books.md).
// Each unit that fixes a gap removes its line here. The test fails if a new gap appears,
// or if a gap is fixed and still listed, so the list stays true.
import test from "node:test";
import assert from "node:assert/strict";
import { runShelfAudit } from "../scripts/shelf-audit.mjs";
import { ALL_CLASSIC_STORYBOOKS } from "../src/data/presets.ts";

const KNOWN_GAPS = [
  "01_pride_and_prejudice · images: 35 pictures linked from another site, not stored in the app",
  "01_pride_and_prejudice · narration: device voice only",
  "04_the_time_machine · narration: device voice only",
  "05_tom_sawyer · images: 36 pictures linked from another site, not stored in the app",
  "05_tom_sawyer · narration: device voice only"
];

test("every gap on the shelf is a known one, and every known gap is still real", () => {
  const actual = runShelfAudit().flatMap((b) => b.gaps.map((g) => `${b.id} · ${g}`));
  const added = actual.filter((g) => !KNOWN_GAPS.includes(g));
  const fixed = KNOWN_GAPS.filter((g) => !actual.includes(g));
  assert.deepEqual(added, [], "new gaps (something became incomplete)");
  assert.deepEqual(fixed, [], "fixed gaps still listed in KNOWN_GAPS (remove them)");
});

test("the shelf check covers every book on the shelf", () => {
  // one row a classic: either its complete edition or its classic reader
  const books = runShelfAudit();
  assert.equal(books.length, ALL_CLASSIC_STORYBOOKS.length);
  assert.ok(books.some((b) => b.id === "alice-1866"));
});
