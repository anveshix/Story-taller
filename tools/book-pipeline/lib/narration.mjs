// Stage 3 (build) — Unit 5a: page timings (वाचन समय) from a recording's word timings.
// The recording is transcribed by stable-ts in CI (tools/book-pipeline/align/transcribe.py);
// here the heard words are matched to the book's words, so the book text stays the master.
export const MIN_CONF = 0.8;
// Unit 5d: believable reading speed (words per second) for a page filled from its neighbours.
export const FILL_RATE = [1.5, 4.5];

/** Plain lower-case word tokens: no accents, no punctuation. */
export function tokens(text) {
  return (text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** [{w, s, e}] Whisper words -> [{t, s, e}] tokens; a word like "don't" gives two tokens. */
export function transcriptTokens(words) {
  const out = [];
  for (const w of words || []) for (const t of tokens(w.w)) out.push({ t, s: w.s, e: w.e });
  return out;
}

/** Longest common subsequence: for each book token, the index of the heard token it matches, or -1. */
export function alignTokens(book, heard) {
  const n = book.length;
  const m = heard.length;
  const match = new Array(n).fill(-1);
  if (!n || !m) return match;
  const w = m + 1;
  const L = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      L[i * w + j] = book[i] === heard[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (book[i] === heard[j]) {
      match[i++] = j++;
    } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) i++;
    else j++;
  }
  return match;
}

const round = (x) => Math.round(x * 100) / 100;

/**
 * pages: the book pages one recording covers, in order. words: that recording's [{w, s, e}].
 * -> Map seq -> { audio: {rec, start, end, conf} } or { voice: "device" } for text pages.
 */
export function pageTimings(pages, words, rec) {
  const heard = transcriptTokens(words);
  const bookTok = [];
  const owner = [];
  for (const p of pages) for (const t of tokens(p.text)) { bookTok.push(t); owner.push(p.seq); }
  const match = alignTokens(bookTok, heard.map((h) => h.t));
  // Pass 1: pages whose own words were heard well enough.
  const timed = [];
  let prevEnd = 0;
  for (const p of pages) {
    if (!p.text) continue;
    const idx = [];
    let total = 0;
    owner.forEach((s, k) => { if (s === p.seq) { total++; if (match[k] >= 0) idx.push(match[k]); } });
    const conf = total ? idx.length / total : 0;
    // firstHeard counts only for a page that was clearly read (8+ of its words heard), so a title
    // page sharing a word or two with the LibriVox intro isn't mistaken for the start of the reading.
    const row = { seq: p.seq, words: total, conf, audio: null, firstHeard: idx.length >= 8 ? heard[idx[0]].s : null };
    if (conf >= MIN_CONF) {
      let start = heard[idx[0]].s;
      const end = heard[idx[idx.length - 1]].e;
      if (start < prevEnd) start = prevEnd;
      if (end > start) { row.audio = { rec, start: round(start), end: round(end), conf: round(conf) }; prevEnd = end; }
    }
    timed.push(row);
  }
  // Pass 2 (Unit 5d): a run of missed pages after a timed page takes the time up to the next
  // timed page (or the recording's last word), split by word count, if the speed is believable.
  const lastHeard = heard.length ? heard[heard.length - 1].e : 0;
  for (let i = 0; i < timed.length; i++) {
    if (timed[i].audio || (i > 0 && !timed[i - 1].audio)) continue;
    let j = i;
    while (j < timed.length && !timed[j].audio) j++;
    let run = timed.slice(i, j);
    let gStart;
    if (i > 0) gStart = timed[i - 1].audio.end;
    else {
      // The recording's opening run (after the LibriVox intro): start at the first heard word;
      // pages before it (title, contents, a poem not read) stay with the device voice.
      const k = run.findIndex((r) => r.firstHeard !== null);
      if (k === -1 || j === timed.length) { i = j - 1; continue; }
      run = run.slice(k);
      gStart = run[0].firstHeard;
    }
    const gEnd = j < timed.length ? timed[j].audio.start : lastHeard;
    const words = run.reduce((n, r) => n + r.words, 0);
    const rate = gEnd > gStart ? words / (gEnd - gStart) : Infinity;
    if (rate >= FILL_RATE[0] && rate <= FILL_RATE[1]) {
      let t = gStart;
      for (const r of run) {
        const end = t + ((gEnd - gStart) * r.words) / words;
        r.audio = { rec, start: round(t), end: round(end), conf: round(r.conf), fill: true };
        t = end;
      }
    }
    i = j - 1;
  }
  const out = new Map();
  for (const r of timed) out.set(r.seq, r.audio ? { audio: r.audio } : { voice: "device" });
  return out;
}

/**
 * Write page audio into chapter files and the narration block into book.json (in memory).
 * narration: {kind, reader, project, licence?, recordings: [{id, url, chapters: [n...]}]}
 * transcripts: {id: words[] | null}. Pages of a recording with no transcript get the device voice.
 */
export function applyNarration({ book, chapters, narration, transcripts }) {
  const byN = new Map(chapters.map((c) => [c.chapter, c]));
  const missing = [];
  let narrated = 0;
  book.narration = {
    kind: narration.kind,
    reader: narration.reader,
    project: narration.project,
    licence: narration.licence || "LibriVox recordings are in the public domain",
    recordings: Object.fromEntries(narration.recordings.map((r) => [r.id, r.url])),
  };
  const covered = new Set(narration.recordings.flatMap((r) => r.chapters));
  for (const c of chapters) {
    if (covered.has(c.chapter)) continue;
    for (const p of c.pages) { delete p.audio; delete p.voice; if (p.text) p.voice = "device"; }
  }
  // A chapter read by more than one recording (Unit C3b) is shared: each recording takes the
  // pages it reads, from the page after the last one the previous recording read.
  const readers = new Map();
  for (const r of narration.recordings) for (const n of r.chapters) readers.set(n, (readers.get(n) || 0) + 1);
  const sharedChapter = (r) => r.chapters.some((n) => readers.get(n) > 1);
  for (const r of narration.recordings) for (const n of r.chapters) for (const p of byN.get(n)?.pages || []) { delete p.audio; delete p.voice; }
  let cursor = 0; // last page seq a recording of a shared chapter read
  const claimed = new Set();
  for (const r of narration.recordings) {
    const shared = sharedChapter(r);
    let pages = r.chapters.flatMap((n) => byN.get(n)?.pages || []);
    if (shared) pages = pages.filter((p) => p.seq > cursor && !claimed.has(p.seq));
    const words = transcripts[r.id];
    if (!words) {
      missing.push(r.id);
      if (!shared) for (const p of pages) if (p.text) p.voice = "device";
      continue;
    }
    const timings = pageTimings(pages, words, r.id);
    let last = Infinity;
    if (shared) {
      last = 0;
      for (const [seq, t] of timings) if (t.audio && !t.audio.fill && seq > last) last = seq;
    }
    for (const [seq, t] of timings) {
      if (seq > last) continue; // left for the next recording
      const p = pages.find((x) => x.seq === seq);
      Object.assign(p, t);
      claimed.add(seq);
      if (t.audio) narrated++;
    }
    if (shared && last) cursor = last;
  }
  // pages of a shared chapter that no recording read stay with the device voice
  for (const r of narration.recordings) {
    if (!sharedChapter(r)) continue;
    for (const n of r.chapters) for (const p of byN.get(n)?.pages || []) if (p.text && !p.audio && !p.voice) p.voice = "device";
  }
  return { missing, narrated };
}
