import * as cheerio from 'cheerio';
import { fetchHtml, parsePrice } from './http.js';

// Amazon renders the price server-side, but the exact container varies by
// layout/A-B test, so we try a list of selectors in priority order.
const PRICE_SELECTORS = [
  '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen',
  '#corePrice_feature_div .a-price .a-offscreen',
  '#priceblock_ourprice',
  '#priceblock_dealprice',
  '.a-price .a-offscreen',
];

export async function scrapeAmazon(url, seed = 0) {
  const html = await fetchHtml(url, { seed });
  const $ = cheerio.load(html);

  // Bot / captcha wall detection so we fail loudly instead of silently
  // recording a null price.
  const title = $('title').text().toLowerCase();
  if (title.includes('robot') || $('form[action="/errors/validateCaptcha"]').length) {
    throw new Error('Amazon returned a captcha / robot check');
  }

  const name = $('#productTitle').text().trim() || null;

  let price = null;
  for (const sel of PRICE_SELECTORS) {
    const p = parsePrice($(sel).first().text());
    if (p) {
      price = p;
      break;
    }
  }

  return { price, name, currency: 'INR', inStock: readStock($, price) };
}

// Availability → true / false / null (unknown, so the checker won't false-alert).
function readStock($, price) {
  const avail = $('#availability').text().toLowerCase().replace(/\s+/g, ' ').trim();
  if (/unavailable|out of stock|not available/.test(avail)) return false;
  if (/in stock|left in stock|only \d+ left|usually (dispatched|ships)/.test(avail)) return true;
  // Fall back to the buy box: an Add-to-Cart / Buy-Now button means purchasable.
  if ($('#add-to-cart-button').length || $('#buy-now-button').length) return true;
  return price != null ? true : null;
}
