import * as cheerio from 'cheerio';
import { fetchHtml, parsePrice } from './http.js';

// WARNING: Flipkart's CSS class names are obfuscated and rotate periodically.
// These selectors WILL break eventually — when they do, open a product page,
// inspect the price element, and add its class here. The regex fallback below
// catches most breakages in the meantime.
const PRICE_SELECTORS = [
  '.Nx9bqj.CxhGGd',
  '._30jeq3._16Jk6d',
  '._30jeq3',
];

const NAME_SELECTORS = ['.VU-ZEz', 'span.B_NuCI', 'h1'];

export async function scrapeFlipkart(url, seed = 0) {
  // Flipkart blocks datacenter IPs — route through the scraping-API proxy when
  // one is configured (falls back to a direct fetch otherwise).
  const html = await fetchHtml(url, { seed, proxy: true });
  const $ = cheerio.load(html);

  let name = null;
  for (const sel of NAME_SELECTORS) {
    const t = $(sel).first().text().trim();
    if (t) {
      name = t;
      break;
    }
  }

  let price = null;
  for (const sel of PRICE_SELECTORS) {
    const p = parsePrice($(sel).first().text());
    if (p) {
      price = p;
      break;
    }
  }
  if (price == null) {
    // Fallback: first "₹" figure on the page (usually the selling price).
    const match = html.match(/₹\s?[\d,]{3,}/);
    if (match) price = parsePrice(match[0]);
  }

  return { price, name, currency: 'INR', inStock: readStock(html, price) };
}

// Flipkart's static HTML is unreliable for stock: per-size "out of stock" /
// "notify me" text appears even on in-stock items, and the real buy button is
// JS-rendered (absent from the fetched HTML). So we trust price presence — an
// in-stock item always shows a price — and only flag OOS when there's no price
// at all AND a strong unavailability signal. This won't catch a Flipkart item
// that goes OOS while still displaying a price; reliable Flipkart stock needs a
// headless browser. Returns true / false / null (unknown).
function readStock(html, price) {
  if (price != null) return true;
  const lower = html.toLowerCase();
  if (/sold out|coming soon|currently unavailable|out of stock|notify me/.test(lower)) return false;
  return null;
}
