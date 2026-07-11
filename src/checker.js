import { listProducts, listHotProducts, updatePrice } from './db.js';
import { getScraper, scrapeWithRetry } from './scrapers/index.js';
import { sendMessage } from './telegram.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (min, max) => Math.floor(min + Math.random() * (max - min));

const SITE_LABEL = { amazon: 'Amazon', flipkart: 'Flipkart' };

export function formatPrice(v) {
  return '₹' + Number(v).toLocaleString('en-IN');
}

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Trim long product titles (Amazon's run to hundreds of chars) for display.
export function shortName(s, n = 72) {
  const t = String(s).trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}

// Check tracked products once. Broadcasts an alert to `alertChatId` when a price
// falls below its target or drops vs the previous run. Returns alert count.
// `onlyHot` restricts the sweep to items flagged for fast polling.
export async function checkAll({ alertChatId, onlyHot = false, log = console.log } = {}) {
  const products = onlyHot ? listHotProducts() : listProducts();
  let alerts = 0;
  let seed = 0;

  for (const p of products) {
    const scraper = getScraper(p.site);
    if (!scraper) {
      log(`Skipping ${p.code}: unknown site "${p.site}"`);
      continue;
    }

    try {
      const r = await scrapeWithRetry(scraper, p.url, seed++);
      if (r.price == null) {
        log(`⚠️  ${p.code} ${p.name}: could not read price`);
        continue;
      }

      const prev = p.last_price;
      const belowTarget = p.target_price != null && r.price <= p.target_price;
      const dropped = prev != null && r.price < prev;

      let alert = null;
      // Alert on EVERY price drop vs the previous check, regardless of target.
      // If the new price is also at/below the target, flag it as a target hit.
      if (dropped) {
        const header = belowTarget
          ? `🎯 <b>TARGET HIT: ${SITE_LABEL[p.site] || p.site}</b>`
          : `📉 <b>PRICE DROP: ${SITE_LABEL[p.site] || p.site}</b>`;
        const targetLine =
          p.target_price != null ? `\n🎯 target ${formatPrice(p.target_price)}${belowTarget ? ' ✅' : ''}` : '';
        alert =
          `${header}\n` +
          `📦 ${esc(shortName(p.name))}\n` +
          `🆔 <code>${p.code}</code>\n` +
          `💰 ${formatPrice(prev)} → ${formatPrice(r.price)}${targetLine}\n` +
          `🛒 ${p.url}`;
      }

      updatePrice(p.id, { price: r.price, belowTarget });

      if (alert && alertChatId) {
        await sendMessage(alertChatId, alert);
        alerts += 1;
        await sleep(400);
      }
      log(`${p.code} ${p.name}: ${formatPrice(r.price)}${prev != null ? ` (was ${formatPrice(prev)})` : ''}`);
    } catch (err) {
      log(`❌ ${p.code} ${p.name}: ${err.message}`);
    }

    // Polite jittered delay between requests.
    await sleep(jitter(1500, 4000));
  }

  return alerts;
}
