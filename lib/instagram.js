// Instagram post/reel/TV downloader: free routes only, chained fallbacks.
//
// Tested 2026-12-18 from the build machine with a public NASA reel
// (https://www.instagram.com/reel/DcMXl1IPNtB/) and photo post
// (https://www.instagram.com/p/Db9IVmrDvQ4/):
//   1. instagramcdn.vercel.app/api/video  -> 200, {status,data:{videoUrl,videos[],images[]}}
//      (photo post: 404 "no video found in this post", falls through)
//   2. apis.davidcyriltech.my.id/instagram -> route exists, 500 "Failed to resolve"
//      on both test links; kept as a fallback for links it can resolve.
//   3. api.ammaricano.my.id/api/download/instagram -> 500 on test links; fallback.
//   4. apiku-niki.vercel.app/api/download/igdl     -> 500 on test links; fallback.
//   5. Direct Instagram: oEmbed (author + caption) and the post page's
//      og:image / og:video tags (facebookexternalhit UA). Always used to
//      enrich metadata; also the media fallback (photo posts resolve here).
// Dead on test day (not chained): siputzx igdl 404, davidcyril
// /download/instagram 404, keith igdl 500 FUNCTION_INVOCATION_FAILED,
// vreden/yupra/okatsu unreachable or 404, embed page has no og media tags.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TIMEOUT_MS = 20000;

function fail(status, code, message) {
  return { ok: false, status, error: { code, message } };
}

// Accept instagram.com /p/, /reel/, /reels/, /tv/ links, with or without
// a username segment: /<user>/reel/<code>/ also works.
function parseInstagramUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return { error: fail(400, 'missing_url', 'Missing url parameter') };
  let u;
  try { u = new URL(raw); } catch { return { error: fail(400, 'invalid_url', 'url is not a valid URL') }; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host !== 'instagram.com' && host !== 'instagr.am') {
    return { error: fail(400, 'invalid_url', 'Only instagram.com post, reel or TV links are supported') };
  }
  const m = u.pathname.match(/^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  if (!m) {
    return { error: fail(400, 'invalid_url', 'Link must be an Instagram /p/, /reel/ or /tv/ link') };
  }
  const kind = m[1] === 'p' ? 'post' : m[1] === 'tv' ? 'tv' : 'reel';
  const code = m[2];
  const canonical = `https://www.instagram.com/${kind === 'post' ? 'p' : kind}/${code}/`;
  return { kind, code, canonical };
}

async function fetchText(url, headers = {}) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'follow',
    headers: { 'user-agent': UA, accept: 'application/json,text/html,*/*', ...headers },
  });
  return { status: r.status, text: await r.text() };
}

async function fetchJson(url) {
  const { status, text } = await fetchText(url);
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML error page etc. */ }
  return { status, json };
}

const MEDIA_URL_RE = /^https?:\/\/\S+$/i;
function looksLikeMedia(url, typeHint) {
  if (!MEDIA_URL_RE.test(url)) return false;
  if (/\.(mp4|mov|webm)(\?|#|$)/i.test(url)) return 'video';
  if (/\.(jpe?g|png|webp)(\?|#|$)/i.test(url)) return 'image';
  // Signed CDN / proxy links often have no extension; trust the key name.
  if (/cdninstagram|fbcdn|rapidcdn|snapcdn/i.test(url)) return typeHint || 'video';
  return null;
}

// Recursively collect media URLs from an arbitrary upstream JSON shape.
// Key names hint the type: video/download/url -> video-ish, image/thumb -> image.
function collectMedia(node, out, keyHint = '', depth = 0) {
  if (depth > 6 || node == null) return;
  if (typeof node === 'string') {
    const hint = /image|thumb|photo|picture/i.test(keyHint) ? 'image'
      : /video|download|media|url|link|result|data/i.test(keyHint) ? 'video' : null;
    const type = looksLikeMedia(node, hint);
    if (type && !/instagram\.com\/(p|reel|tv)\//i.test(node)) out.push({ type, url: node });
    return;
  }
  if (Array.isArray(node)) { for (const v of node) collectMedia(v, out, keyHint, depth + 1); return; }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (/^(thumbnail|thumb|image|poster|preview)$/i.test(k) && typeof v === 'string') continue; // handled as thumbnail
      collectMedia(v, out, k, depth + 1);
    }
  }
}

function pickString(node, keys, depth = 0) {
  if (depth > 5 || node == null || typeof node !== 'object') return null;
  for (const k of keys) {
    if (typeof node[k] === 'string' && node[k].trim()) return node[k].trim();
  }
  for (const v of Object.values(node)) {
    const found = pickString(v, keys, depth + 1);
    if (found) return found;
  }
  return null;
}

function normalizeUpstream(json) {
  if (!json || typeof json !== 'object') return null;
  if (json.status === false || json.success === false || json.error) return null;
  const media = [];
  collectMedia(json, media);
  const seen = new Set();
  const deduped = media.filter((m) => !seen.has(m.url) && seen.add(m.url));
  if (!deduped.length) return null;
  return {
    media: deduped,
    thumbnail: pickString(json, ['thumbnail', 'thumb', 'poster', 'preview', 'image']),
    caption: pickString(json, ['caption', 'title', 'description']),
    author: pickString(json, ['author', 'username', 'owner', 'uploader']),
  };
}

// Free upstream routes, in tested order. Each returns normalized media or null.
const UPSTREAMS = [
  {
    name: 'instagramcdn',
    url: (link) => `https://instagramcdn.vercel.app/api/video?postUrl=${encodeURIComponent(link)}`,
  },
  {
    name: 'davidcyril',
    url: (link) => `https://apis.davidcyriltech.my.id/instagram?url=${encodeURIComponent(link)}`,
  },
  {
    name: 'ammaricano',
    url: (link) => `https://api.ammaricano.my.id/api/download/instagram?url=${encodeURIComponent(link)}`,
  },
  {
    name: 'niki',
    url: (link) => `https://apiku-niki.vercel.app/api/download/igdl?url=${encodeURIComponent(link)}`,
  },
];

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function ogTag(html, property) {
  const re = new RegExp(`<meta[^>]+(?:property|name)="${property}"[^>]+content="([^"]*)"`, 'i');
  const re2 = new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="${property}"`, 'i');
  const m = html.match(re) || html.match(re2);
  return m ? decodeEntities(m[1]) : null;
}

// Direct Instagram metadata: oEmbed (author + caption) and og: tags
// (thumbnail, sometimes og:video). Best-effort; never throws.
async function directMeta(canonical) {
  const meta = { author: null, caption: null, thumbnail: null, ogVideo: null };
  const jobs = [
    (async () => {
      const { json } = await fetchJson(`https://www.instagram.com/api/v1/oembed/?url=${encodeURIComponent(canonical)}`);
      if (json) {
        meta.author = json.author_name || null;
        meta.caption = json.title || null;
        meta.thumbnail = json.thumbnail_url || meta.thumbnail;
      }
    })(),
    (async () => {
      const { text } = await fetchText(canonical, { 'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)' });
      meta.thumbnail = ogTag(text, 'og:image') || meta.thumbnail;
      meta.ogVideo = ogTag(text, 'og:video') || ogTag(text, 'og:video:secure_url');
      if (!meta.caption) {
        const title = ogTag(text, 'og:title');
        // og:title shape: '<Name> on Instagram: "<caption>"'
        const m = title && title.match(/on Instagram:\s*"?([\s\S]*?)"?\s*$/);
        if (m) meta.caption = m[1];
      }
    })(),
  ];
  await Promise.allSettled(jobs);
  return meta;
}

async function resolve(input) {
  const parsed = parseInstagramUrl(input);
  if (parsed.error) return parsed.error;
  const { kind, code, canonical } = parsed;

  const metaPromise = directMeta(canonical);
  let found = null;
  let source = null;
  for (const upstream of UPSTREAMS) {
    try {
      const { json } = await fetchJson(upstream.url(canonical));
      const normalized = normalizeUpstream(json);
      if (normalized) { found = normalized; source = upstream.name; break; }
    } catch { /* timeout / network: try next route */ }
  }
  const meta = await metaPromise;

  let media = found ? found.media : [];
  if (!media.length && meta.ogVideo) {
    media = [{ type: 'video', url: meta.ogVideo }];
    source = 'instagram-og';
  }
  if (!media.length && kind === 'post' && meta.thumbnail) {
    // Photo post: og:image is the image itself.
    media = [{ type: 'image', url: meta.thumbnail }];
    source = 'instagram-og';
  }
  if (!media.length) {
    if (!meta.author && !meta.thumbnail) {
      return fail(404, 'not_found', 'Post not found, private, or Instagram blocked the lookup');
    }
    return fail(502, 'upstream_failed', 'Could not get a direct media link for this post right now, try again later');
  }

  const thumbnail = (found && found.thumbnail) || meta.thumbnail || null;
  const type = media.length > 1 ? 'carousel'
    : media[0].type === 'video' ? (kind === 'post' ? 'video' : kind) : 'image';
  return {
    ok: true,
    result: {
      type,
      shortcode: code,
      source,
      media: media.map((m) => ({ type: m.type, url: m.url, thumbnail: m.type === 'video' ? thumbnail : m.url })),
      thumbnail,
      caption: (found && found.caption) || meta.caption || null,
      author: (found && found.author) || meta.author || null,
      url: canonical,
    },
  };
}

async function download(input) {
  return resolve(input);
}

async function info(input) {
  const r = await resolve(input);
  if (!r.ok) return r;
  const { media, ...rest } = r.result;
  return { ok: true, result: { ...rest, mediaCount: media.length, mediaTypes: media.map((m) => m.type) } };
}

module.exports = { download, info, parseInstagramUrl };
