// Stage 3 (build) — Unit 4a: Wikisource/Commons API client. Node stdlib fetch only.
// Runs in GitHub Actions (this cloud session cannot reach Wikisource).
import { stripNoinclude, htmlToPage, decodeEntities } from "./text.mjs";

const UA = "book-pipeline/1.0 (static site build; Node fetch)";
const BATCH = 50;
const RENDER_BATCH = 12;

export function licenseFromMeta(meta) {
  const v = (k) => decodeEntities(String(meta?.[k]?.value ?? "").replace(/<[^>]+>/g, "")).trim();
  return { license: v("LicenseShortName"), licenseUrl: v("LicenseUrl"), artist: v("Artist") };
}

export function createWikisourceClient({ site, fetchImpl = globalThis.fetch, delayMs = 400, retryBaseMs = 2000, maxTries = 6, timeoutMs = 60000, log = () => {} }) {
  const api = `https://${site}/w/api.php`;
  const sleep = (ms) => (ms ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

  async function once(params, post) {
    const all = { format: "json", formatversion: "2", maxlag: "5", ...params };
    const body = new URLSearchParams(all);
    const signal = AbortSignal.timeout(timeoutMs); // never wait forever on one request
    try {
      return await (post
        ? fetchImpl(api, { method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" }, body: body.toString(), signal })
        : fetchImpl(`${api}?${body}`, { headers: { "User-Agent": UA }, signal }));
    } catch (err) {
      return { ok: false, status: 0, error: err }; // network error or timeout: retried like 503
    }
  }

  /** One API call, polite: waits between calls, backs off on 429/503/maxlag. */
  async function call(params, { post = false } = {}) {
    for (let attempt = 1; ; attempt++) {
      const res = await once(params, post);
      const busy = res.status === 429 || res.status === 503 || res.status === 0;
      const json = busy ? null : res.ok ? await res.json() : null;
      const lag = json?.error?.code === "maxlag" || /busy|ratelimited/i.test(json?.error?.code || ""); // busy search counts too
      if ((busy || lag) && attempt < maxTries) {
        log(`  Wikisource busy (${res.status || "timeout"}), waiting before try ${attempt + 1}`);
        const after = Number(res.headers?.get?.("retry-after"));
        await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : retryBaseMs * 2 ** (attempt - 1));
        continue;
      }
      if (!res.ok) throw new Error(`Wikisource API HTTP ${res.status}${res.error ? ` (${res.error.message})` : ""}`);
      if (json.error) throw new Error(`Wikisource API error: ${json.error.info || json.error.code}`);
      await sleep(delayMs);
      return json;
    }
  }

  const content = (p) => p?.revisions?.[0]?.slots?.main?.content ?? p?.revisions?.[0]?.content ?? "";

  async function wikitext(title) {
    const j = await call({ action: "query", titles: title, prop: "revisions", rvprop: "content", rvslots: "main" });
    return content(j.query?.pages?.[0]);
  }

  /** Main page + all its subpages: [{ title, wikitext }]. */
  async function chapterPages(title) {
    const out = [{ title, wikitext: await wikitext(title) }];
    let cont = {};
    do {
      const j = await call({
        action: "query",
        generator: "allpages",
        gapnamespace: "0",
        gapprefix: `${title}/`,
        gaplimit: "50",
        prop: "revisions",
        rvprop: "content",
        rvslots: "main",
        ...cont,
      });
      for (const p of j.query?.pages || []) out.push({ title: p.title, wikitext: content(p) });
      cont = j.continue || null;
    } while (cont);
    return out;
  }

  async function pageCount(index) {
    const j = await call({ action: "query", titles: `File:${index}`, prop: "imageinfo", iiprop: "size|url" });
    const info = j.query?.pages?.[0]?.imageinfo?.[0];
    if (!info?.pagecount) throw new Error(`No page count for File:${index}`);
    return { pages: info.pagecount, scanUrl: info.descriptionurl || "" };
  }

  /**
   * Renders many page bodies in one parse call (Wikisource rate-limits per request).
   * Each body is wrapped in its own <div id="bp-page-N">; the HTML is then split on those ids.
   */
  async function renderBodies(index, items) {
    const out = new Map();
    const todo = items.filter((it) => it.body.trim());
    for (const it of items) if (!it.body.trim()) out.set(it.seq, { text: "", images: [] });
    for (let i = 0; i < todo.length; i += RENDER_BATCH) {
      const chunk = todo.slice(i, i + RENDER_BATCH);
      const text = chunk.map((it) => `<div id="bp-page-${it.seq}">\n${it.body}\n</div>`).join("\n");
      const j = await call(
        { action: "parse", title: `Page:${index}/${chunk[0].seq}`, text, contentmodel: "wikitext", prop: "text", disablelimitreport: "1", disableeditsection: "1" },
        { post: true },
      );
      const html = String(j.parse?.text ?? "");
      const marks = chunk.map((it) => ({ seq: it.seq, at: html.indexOf(`id="bp-page-${it.seq}"`) }));
      marks.forEach((m, k) => {
        if (m.at < 0) throw new Error(`Render lost page ${m.seq} of ${index}`);
        const start = html.indexOf(">", m.at) + 1;
        const end = k + 1 < marks.length ? html.lastIndexOf("<", marks[k + 1].at) : html.length;
        out.set(m.seq, htmlToPage(html.slice(start, end)));
      });
    }
    return out;
  }

  /** Map(seq -> { exists, quality, text, images }) for scan pages 1..count. */
  async function fetchPages(index, count) {
    const out = new Map();
    for (let start = 1; start <= count; start += BATCH) {
      const seqs = [];
      for (let s = start; s < start + BATCH && s <= count; s++) seqs.push(s);
      const j = await call({
        action: "query",
        titles: seqs.map((s) => `Page:${index}/${s}`).join("|"),
        prop: "revisions|proofread",
        rvprop: "content",
        rvslots: "main",
      });
      const byTitle = new Map((j.query?.pages || []).map((p) => [p.title, p]));
      const items = [];
      for (const s of seqs) {
        const p = byTitle.get(`Page:${index}/${s}`);
        if (!p || p.missing) out.set(s, { exists: false, quality: null, text: "", images: [] });
        else items.push({ seq: s, quality: p.proofread?.quality ?? null, body: stripNoinclude(content(p)) });
      }
      const rendered = await renderBodies(index, items);
      log(`  pages ${seqs[0]}-${seqs[seqs.length - 1]} of ${count} fetched`);
      for (const it of items) out.set(it.seq, { exists: true, quality: it.quality, ...rendered.get(it.seq) });
    }
    return out;
  }

  /** Map(file -> { thumbUrl, descriptionUrl, license, licenseUrl, artist }) from Commons/local. */
  // 1280 is a standard Wikimedia thumbnail width: served from cache, so it is throttled less.
  /**
   * Unit C3a: the first file whose name starts with `prefix` and matches `pattern`, or null.
   * Lists files by name (list=allimages) instead of using search, which Commons often turns away.
   */
  async function findFile(prefix, pattern) {
    const j = await call({ action: "query", list: "allimages", aiprefix: String(prefix).replace(/ /g, "_"), ailimit: "50" });
    const re = new RegExp(pattern, "i");
    const hit = (j.query?.allimages || []).map((r) => String(r.name || r.title).replace(/^File:/, "").replace(/_/g, " ")).find((t) => re.test(t));
    return hit || null;
  }

  /** Unit C4: the main page (before any "/") that transcludes pages of this scan, or null. */
  async function workForIndex(index, probe = [20, 40, 60, 80]) {
    const counts = new Map();
    for (const n of probe) {
      const j = await call({ action: "query", titles: `Page:${index}/${n}`, prop: "transcludedin", tinamespace: "0", tilimit: "50" });
      for (const t of j.query?.pages?.[0]?.transcludedin || []) {
        const main = String(t.title).split("/")[0];
        counts.set(main, (counts.get(main) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }

  async function imageInfo(files, width = 1280) {
    const out = new Map();
    const list = [...new Set(files)];
    for (let i = 0; i < list.length; i += BATCH) {
      const chunk = list.slice(i, i + BATCH);
      const j = await call({
        action: "query",
        titles: chunk.map((f) => `File:${f}`).join("|"),
        prop: "imageinfo",
        iiprop: "url|extmetadata",
        iiurlwidth: String(width),
      });
      for (const p of j.query?.pages || []) {
        const info = p.imageinfo?.[0];
        if (!info) continue;
        const file = p.title.replace(/^File:/, "");
        const rec = {
          thumbUrl: info.thumburl || info.url,
          url: info.url || "", // the file itself (audio has an icon as its thumbnail)
          descriptionUrl: info.descriptionurl || "",
          ...licenseFromMeta(info.extmetadata),
        };
        out.set(file, rec);
        out.set(file.replace(/ /g, "_"), rec);
      }
    }
    return out;
  }

  return { call, wikitext, chapterPages, pageCount, fetchPages, imageInfo, findFile, workForIndex };
}
