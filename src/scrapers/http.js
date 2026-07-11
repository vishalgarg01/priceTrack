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

// --- Optional scraping-API proxy, for sites that block datacenter IPs (Flipkart) ---
const SCRAPER_API_KEY = process.env.SCRAPER_API_KEY;
// Template with {key} and {url} placeholders. Default = ScraperAPI; override via
// SCRAPER_API_URL to use a different provider.
const SCRAPER_API_TEMPLATE =
  process.env.SCRAPER_API_URL || 'https://api.scraperapi.com/?api_key={key}&url={url}';

export function hasProxy() {
  return !!SCRAPER_API_KEY;
}

function proxiedUrl(target) {
  if (!SCRAPER_API_KEY) return null;
  return SCRAPER_API_TEMPLATE.replace('{key}', encodeURIComponent(SCRAPER_API_KEY)).replace(
    '{url}',
    encodeURIComponent(target)
  );
}

function browserHeaders(seed, referer) {
  return {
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
  };
}

// Fetch a page's HTML. With { proxy: true } and a configured scraping API, the
// request is routed through the API's residential IPs — needed for Flipkart from
// a cloud host. Without a key configured, it falls back to a direct fetch.
export async function fetchHtml(url, { seed = 0, timeoutMs = 20000, proxy = false } = {}) {
  const via = proxy ? proxiedUrl(url) : null;
  const target = via || url;
  // Proxy/residential fetches are much slower — give them more time.
  const effectiveTimeout = via ? Math.max(timeoutMs, 70000) : timeoutMs;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);
  let referer;
  try {
    referer = new URL(url).origin + '/';
  } catch {
    /* leave undefined */
  }
  // When proxying, the API fetches the target itself, so send it only minimal headers.
  const headers = via ? { Accept: 'text/html,*/*' } : browserHeaders(seed, referer);
  try {
    const res = await fetch(target, { signal: controller.signal, redirect: 'follow', headers });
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
