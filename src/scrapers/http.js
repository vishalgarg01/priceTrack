// Shared HTTP + price-parsing helpers for the site scrapers.
//
// NOTE: we deliberately do NOT set an `Accept-Encoding` header. Node's built-in
// fetch (undici) negotiates and transparently decompresses gzip/br for us. If we
// set it manually we'd risk receiving raw compressed bytes that cheerio can't read.

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
];

export function pickUserAgent(seed = 0) {
  return USER_AGENTS[Math.abs(seed) % USER_AGENTS.length];
}

export async function fetchHtml(url, { seed = 0, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let referer;
  try {
    referer = new URL(url).origin + '/';
  } catch {
    /* leave undefined */
  }
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': pickUserAgent(seed),
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
        'Upgrade-Insecure-Requests': '1',
        'sec-ch-ua': '"Chromium";v="125", "Not.A/Brand";v="24"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        ...(referer ? { Referer: referer } : {}),
      },
    });
    if (!res.ok) {
      // 429/503/529 = rate-limited / blocked (common for datacenter IPs). Mark
      // it so callers can show a friendly message instead of a raw error.
      const blocked = [429, 503, 529].includes(res.status);
      const err = new Error(`HTTP ${res.status} for ${url}`);
      err.blocked = blocked;
      err.status = res.status;
      throw err;
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Turn a raw price string like "₹1,23,456.00" into the number 123456.
export function parsePrice(raw) {
  if (raw == null) return null;
  const cleaned = String(raw).replace(/[^\d.,]/g, '');
  if (!cleaned) return null;
  const normalized = cleaned.replace(/,/g, '');
  const value = parseFloat(normalized);
  return Number.isFinite(value) ? value : null;
}
