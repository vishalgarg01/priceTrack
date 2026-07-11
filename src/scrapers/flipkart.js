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
  const html = await fetchHtml(url, { seed });
  const $ = cheerio.load(html);

  let name = null;
  for (const sel of NAME_SELECTORS) {
    const t = $(sel).first().text().trim();
    if (t) {
      name = t;
      break;
    }
  }

  for (const sel of PRICE_SELECTORS) {
    const price = parsePrice($(sel).first().text());
    if (price) return { price, name, currency: 'INR' };
  }

  // Fallback: first "₹" figure on the page (usually the selling price).
  const match = html.match(/₹\s?[\d,]{3,}/);
  if (match) {
    const price = parsePrice(match[0]);
    if (price) return { price, name, currency: 'INR' };
  }

  return { price: null, name, currency: 'INR' };
}
