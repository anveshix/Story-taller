# Self-review (स्व-समीक्षा) — every book complete, part 1 (C1–C4, C8, C9), Dec 26 2026

**Stage:** 5 Review, against docs/review.md. Branch `books/complete-shelf`. Stage 6 (README, CHANGELOG v1.5.0) in the same branch.

| Check | Result | Note |
|---|---|---|
| Matches the approved spec (docs/specs/complete-books.md) | ✓ | C1–C4, C8, C9 done; C5–C7 build on a separate branch |
| No new dependency | ✓ | Node standard library, stable-ts (approved Dec 26), ffmpeg in CI |
| Tests first, all pass | ✓ | App 112 of 112 (first time all pass); pipeline 76 pass |
| Coverage ≥ 80% | ✓ | Pipeline 99%+ lines, 91%+ branches |
| `tsc --noEmit`, `vite build` | ✓ | Both pass |
| Every page present (पूर्णता) | ✓ | Alice 228, The Prophet 132, The Hound 408, Siddhartha 386; verify PASS, 0 errors |
| Licence and credit | ✓ | Every picture, track and text credited in each book's credits.json; music is CC BY 3.0 (Kevin MacLeod); LibriVox readings are public domain |
| Remote links load | ✓ | 125 remote pictures and tracks checked in CI |
| Hindi term beside new labels | ✓ | No new reader labels; docs bilingual headings |
| Privacy | ✓ | Nothing about Paras or a place added |
| Narration listened to | ✗ open | No audio player in the build session. Pages timed from their neighbours: The Prophet 11, The Hound 48, Siddhartha 15; a run of 7 Hound pages (319–325) uses the device voice |
| Hound folder size | ✗ open | 25 MB, at the limit; its pictures can be re-saved smaller if it grows |
| Old classic files | ✓ kept | public/assets/books/*_full.json stay; the shelf opens the complete edition instead |
