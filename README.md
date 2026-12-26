# Narrated Storybook Maker

An illustrated storybook and dramatized audiobook studio powered by the Gemini
Managed Agent (`gemini-4-neon`), `gemini-3.8-flash` (folio generation),
`gemini-3.1-flash-lite-image` (illustrations), and `gemini-3.8-flash-tts`
(single- and multi-speaker speech synthesis).

## Environment Variables

Copy `.env.example` to `.env` for local runs, or configure the variables below
in your Cloud Run / hosting environment:

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes | Gemini API key used server-side for Managed Agent, folio, illustration, and TTS requests. Never exposed to the browser. |
| `FILE_TOKEN_SECRET` | Yes (production) | Random secret of at least 16 characters (for example, generated with `openssl rand -hex 32`). Used to derive AES-256-GCM and HMAC-SHA256 keys for stateless opaque environment/interaction and file capability tokens. When unset in production (`NODE_ENV=production`, Cloud Run `K_SERVICE`, or `APP_URL` set without `VITE_DEV=true`), token-protected endpoints fail closed with HTTP `500` and log a configuration error. In local development (`npm run dev`), an ephemeral secret is generated automatically. |
| `APP_URL` | Optional | Public origin URL of your deployment (e.g., `https://your-service.example.com`), added to the server's `Origin` allowlist for self-hosted or forked Cloud Run deployments. |
| `PORT` | Optional | HTTP port to listen on (defaults to `3000`; Cloud Run sets `PORT` automatically). |

## Running Locally

```bash
cp .env.example .env
# Populate GEMINI_API_KEY in .env (FILE_TOKEN_SECRET is optional in dev)
npm install
npm run dev
```

## Production Build & Self-Hosting

```bash
export GEMINI_API_KEY="<your-gemini-api-key>"
export FILE_TOKEN_SECRET="$(openssl rand -hex 32)"
# Optional: set APP_URL if hosting on a custom origin
npm run build
npm start
```

For multi-instance Cloud Run deployments, store `FILE_TOKEN_SECRET` in Secret
Manager or as a shared service-level environment variable so all instances can
decrypt and verify opaque tokens across requests.

## Complete public-domain books (पूरी पुस्तकें)

Full books are added page by page from a scanned original edition, with nothing skipped.
Spec: [`docs/specs/book-pipeline.md`](docs/specs/book-pipeline.md). Review checklist: [`docs/review.md`](docs/review.md).

| Step | Command |
| --- | --- |
| Add a book | Write `tools/book-pipeline/sources/<id>.json` (edition, Wikisource title, licence basis in India and the US) |
| Build it | `npm run books:build -- <id>` (or push to a `books/**` branch; the **Book pipeline** workflow builds and commits it) |
| Check it | `npm run books:verify` (every scan page present, text checksum, every file credited) |
| Unit tests | `npm run test:books` (coverage gate 80%) |
| Shelf check | `npm run books:shelf` (what each shelf book still lacks: pages, pictures, music, narration) |

A source can name its Wikisource page (`wikisource.title`) or only its scan (`wikisource.index`),
or, for a text with no scan, a Project Gutenberg file (`from.fullJson`). `music` takes a Commons
file or a file already in the repo with its credit; `extraImages` places pictures of our own in a
chapter.

Output lives in `public/books/<id>/`: `book.json`, `chapters/NN.json`, `img/`, `credits.json` and
`coverage-report.md`. Music beds or other files added by hand stay through rebuilds if they have a
`credits.json` entry. The reader opens these from the Bookshelf. The pipeline uses Node's standard
library only and never sends book text through an AI model.

### Human narration (वाचन)

A book whose source file has a `narration` block plays a LibriVox recording page by page. The
**Book narration** workflow (push to a `books/**` branch) transcribes each chapter MP3 with
`stable-ts` on CPU, matches the heard words to each page, and writes every page's start and end
time. Pages the recording doesn't read, like the title page or a poem the reader left out, use the
device voice. Run it locally with `pip install -r tools/book-pipeline/align/requirements.txt`, then
`python3 tools/book-pipeline/align/transcribe.py --audio <mp3> --out tools/book-pipeline/cache/<id>/words-<rec>.json`
and `node tools/book-pipeline/cli.mjs narrate <id>`. The audio streams from archive.org and is not
stored in this repo. In the reader, **Listen (सुनें)** plays the open page and turns to the next one.

## Licence and credits (लाइसेंस और श्रेय)

*Stage 6 of the Dec 26 licence clean-up.*

- The app started from Google AI Studio's "audio-storybooks" starter app, licensed under
  Apache-2.0. See [NOTICE](NOTICE) and [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).
- [LICENSE](LICENSE) covers only PP Developers' own work. Public-domain books and pictures,
  the Apache-2.0 starter code and Creative Commons music keep their own terms.
- No Google demo pictures, recordings or music are used. Book pictures are public-domain
  plates from Wikimedia Commons. `npm run media:check` (and the *Media licence check* workflow)
  asks Commons that every linked file exists and is public domain, CC0 or CC BY.
- Kevin MacLeod's CC BY 3.0 music is credited on screen next to the music button, with a link
  to the licence.
- The home page's **Credits** button lists every outside source (`src/data/credits.ts`).
  Bundled package licences are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (`npm run notices`).
- Pictures must be public domain in India as well as the US: an artist who died less than 60
  years ago is not, whatever Commons says about the US.
- The optional Gemini server mode (`/api/generate-storybook`) falls under Google's Gemini API
  terms, which do not allow apps for users under 18. The static website does not use it.
