// Stage 3 (build) — Unit C2: every remote picture and track the app links to must load.
const MEDIA = /\.(jpe?g|png|webp|gif|svg|mp3|ogg|m4a)$/i;
const UA = { "User-Agent": "media-link-check/1.0 (static site CI)" };

/** https links to pictures and audio in a text, once each, sorted. */
export function remoteMediaUrls(text) {
  const out = new Set();
  for (const m of text.matchAll(/https:\/\/[^"'\s)<>\\]+/g)) {
    const u = m[0];
    if (/^https:\/\/commons\.wikimedia\.org\/wiki\//.test(u)) continue; // a file page, not the file
    if (MEDIA.test(u.split(/[?#]/)[0])) out.add(u);
  }
  return [...out].sort();
}

/** A Commons thumbnail link (on upload. or the non-existent thumb. host) → the original file. */
export function originalCommonsUrl(url) {
  const m = url.match(/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/thumb\/([0-9a-f]\/[0-9a-f]{2}\/[^/]+)\/[^/]+$/);
  return m ? `https://upload.wikimedia.org/wikipedia/commons/${m[1]}` : url;
}

async function probeOnce(url, fetchImpl) {
  try {
    let res = await fetchImpl(url, { method: "HEAD", headers: UA, redirect: "follow" });
    if (res.status === 405 || res.status === 403) {
      res = await fetchImpl(url, { method: "GET", headers: { ...UA, Range: "bytes=0-0" }, redirect: "follow" });
    }
    return { url, ok: res.ok, status: res.status, retryAfter: res.headers?.get?.("retry-after") };
  } catch (err) {
    const code = err?.cause?.code || (String(err?.message).match(/E[A-Z]+/) || [String(err?.message)])[0];
    return { url, ok: false, status: code };
  }
}

async function probe(url, fetchImpl, sleep, tries = 5) {
  let r;
  for (let t = 0; t < tries; t++) {
    r = await probeOnce(url, fetchImpl);
    if (r.status !== 429) break;
    if (t < tries - 1) await sleep((Number(r.retryAfter) > 0 ? Number(r.retryAfter) : 2 ** (t + 1)) * 1000);
  }
  return { url: r.url, ok: r.ok, status: r.status };
}

const realSleep = (ms) => new Promise((res) => setTimeout(res, ms));

/**
 * Check links a few at a time; results in the order given. Wikimedia limits how fast a
 * client may ask, so the default is two at a time with a short pause, and a 429 waits and tries again.
 */
export async function checkLinks(urls, fetchImpl = fetch, { parallel = 2, pause = 250, sleep = realSleep } = {}) {
  const out = new Array(urls.length);
  let next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const i = next++;
      out[i] = await probe(urls[i], fetchImpl, sleep);
      if (pause) await sleep(pause);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, urls.length) }, worker));
  return out;
}

const COMMONS_FILE = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/;
export const isCommonsUpload = (u) => COMMONS_FILE.test(u);

/**
 * Upload links to Wikimedia Commons, checked through the Commons API (50 files a call): the file
 * must exist and sit at that path. Loading each file would be slow and Wikimedia limits it (429).
 */
export async function checkCommonsUrls(urls, fetchImpl = fetch) {
  const fileOf = (u) => decodeURIComponent(u.match(COMMONS_FILE)[1]).replace(/_/g, " ");
  const names = [...new Set(urls.map(fileOf))];
  const info = new Map();
  for (let i = 0; i < names.length; i += 50) {
    const batch = names.slice(i, i + 50);
    const api = "https://commons.wikimedia.org/w/api.php?" + new URLSearchParams({
      action: "query", format: "json", prop: "imageinfo", iiprop: "url", titles: batch.map((f) => `File:${f}`).join("|"),
    });
    const res = await fetchImpl(api, { headers: UA });
    if (!res.ok) throw new Error(`Commons API answered ${res.status}`);
    const data = await res.json();
    for (const page of Object.values(data.query?.pages || {})) {
      const name = String(page.title).replace(/^File:/, "").replace(/_/g, " ");
      info.set(name, page.missing !== undefined || !page.imageinfo ? null : page.imageinfo[0].url);
    }
  }
  const same = (a, b) => decodeURIComponent(a) === decodeURIComponent(b);
  return urls.map((url) => {
    const real = info.get(fileOf(url));
    if (!real) return { url, ok: false, status: "missing on Commons" };
    return same(originalCommonsUrl(url), real.split("?")[0]) ? { url, ok: true, status: 200 } : { url, ok: false, status: "wrong path", real };
  });
}
