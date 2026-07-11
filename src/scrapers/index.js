import { scrapeAmazon } from './amazon.js';
import { scrapeFlipkart } from './flipkart.js';

const SCRAPERS = { amazon: scrapeAmazon, flipkart: scrapeFlipkart };

export function getScraper(site) {
  return SCRAPERS[site];
}

// Infer the site from a product URL's hostname — including the official short
// links (amzn.to / a.co, fkrt.cc / dl.flipkart.com). The scrapers follow the
// redirect to the real product page, so short links work end-to-end.
export function siteFromUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('amazon.') || /^amzn\./.test(host) || host === 'a.co') return 'amazon';
    if (host.includes('flipkart.') || /^fkrt\./.test(host)) return 'flipkart';
  } catch {
    /* not a URL */
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (min, max) => Math.floor(min + Math.random() * (max - min));

// Retry a scrape a few times. Amazon captchas are intermittent, so retrying
// with a different user-agent (via a bumped seed) and a backoff often succeeds.
export async function scrapeWithRetry(scraper, url, seed, attempts = 3) {
  let lastErr;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await scraper(url, seed + attempt * 7);
    } catch (err) {
      lastErr = err;
      if (attempt < attempts - 1) await sleep(jitter(2000, 5000));
    }
  }
  throw lastErr;
}
