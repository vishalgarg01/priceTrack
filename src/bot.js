import { getUpdates, sendMessage, sendLines, setMyCommands } from './telegram.js';
import { addProduct, listProducts, removeByCode, setTarget, setHot, countHot } from './db.js';
import { getScraper, scrapeWithRetry, siteFromUrl } from './scrapers/index.js';
import { checkAll, formatPrice, shortName, esc } from './checker.js';

// chatId -> product code awaiting a target-price reply (in-memory; lost on restart,
// which is fine — the user can always /setprice later).
const pendingTarget = new Map();

// Soft cap on fast-polled items — keeps request volume safe. Not enforced, just warned.
const HOT_LIMIT = 10;

const HELP = `👋 <b>Price Tracker</b>
Track Amazon.in &amp; Flipkart prices. Commands:

/add &lt;url&gt; — track a product
/list — show tracked products
/remove &lt;code&gt; — stop tracking (e.g. /remove AMZ001)
/setprice &lt;code&gt; &lt;price&gt; — set a target price
/hot &lt;code&gt; — 🔥 poll this item every couple of minutes
/unhot &lt;code&gt; — back to the normal slow check
/check — check all prices right now
/help — show this message

🟢 You'll also get automatic back-in-stock / out-of-stock alerts.`;

function extractUrl(text) {
  // Accept full URLs (https://…) and scheme-less links (amazon.in/…, www.flipkart.com/…),
  // since Telegram sends what the user typed and people often omit https://.
  const m = text.match(/https?:\/\/\S+/i) || text.match(/\b(?:www\.)?[a-z0-9][a-z0-9.-]*\.[a-z]{2,}\/\S+/i);
  if (!m) return null;
  return /^https?:\/\//i.test(m[0]) ? m[0] : 'https://' + m[0];
}

export async function handleUpdate(update, { alertChatId } = {}) {
  const msg = update.message || update.channel_post;
  if (!msg || !msg.text) return;

  const chatId = msg.chat.id;
  const text = msg.text.trim();
  const from = msg.from?.first_name || msg.from?.username || String(msg.from?.id || 'someone');
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, ''); // strip @botname in groups

  try {
    if (cmd === '/start' || cmd === '/help') {
      await sendMessage(chatId, HELP);
    } else if (cmd === '/add') {
      const url = extractUrl(text);
      if (!url) return void (await sendMessage(chatId, '⚠️ Usage: <code>/add &lt;product url&gt;</code>'));
      const site = siteFromUrl(url);
      if (!site) return void (await sendMessage(chatId, '⚠️ Only Amazon.in and Flipkart URLs are supported.'));

      await sendMessage(chatId, '🔎 Fetching…');
      let r;
      try {
        r = await scrapeWithRetry(getScraper(site), url, 0);
      } catch (e) {
        if (e.blocked) {
          return void (await sendMessage(
            chatId,
            `⚠️ ${site === 'flipkart' ? 'Flipkart' : 'Amazon'} is blocking requests from the server right now (HTTP ${e.status}). This is common for Flipkart from cloud hosts — Amazon works reliably, Flipkart may be intermittent. Try again later.`
          ));
        }
        throw e;
      }
      if (r.price == null && r.inStock == null) {
        return void (await sendMessage(chatId, '❌ Could not read that page. The link may be invalid or temporarily blocked — try again in a minute.'));
      }
      const p = addProduct({ site, url, name: r.name || url, price: r.price, inStock: r.inStock, addedBy: from });
      pendingTarget.set(chatId, p.code);
      const statusLine =
        r.price != null
          ? `current price ${formatPrice(r.price)}`
          : r.inStock === false
            ? 'currently 🔴 out of stock'
            : 'price unavailable right now';
      await sendMessage(
        chatId,
        `✅ <b>${shortName(p.name)}</b>\nAdded as <code>${p.code}</code> — ${statusLine}\n\nReply with a target price (a number), or /skip to alert on any drop / restock.`
      );
    } else if (cmd === '/skip') {
      const code = pendingTarget.get(chatId);
      if (code) {
        pendingTarget.delete(chatId);
        await sendMessage(chatId, `👍 <code>${code}</code> will alert on any price drop.`);
      } else {
        await sendMessage(chatId, 'Nothing to skip.');
      }
    } else if (cmd === '/list') {
      const rows = listProducts();
      if (!rows.length) return void (await sendMessage(chatId, 'No products tracked yet. Use <code>/add &lt;url&gt;</code>.'));
      const lines = rows.map((p) => {
        const price = p.last_price != null ? formatPrice(p.last_price) : '—';
        const target = p.target_price != null ? `target ${formatPrice(p.target_price)}` : 'any drop';
        const flame = p.hot ? ' 🔥' : '';
        const stock = p.in_stock === 0 ? ' 🔴' : '';
        const nameLink = `<a href="${esc(p.url)}">${esc(shortName(p.name))}</a>`;
        return `<code>${p.code}</code>${flame}${stock} ${nameLink}\n   ${price} · ${target}`;
      });
      await sendLines(chatId, `📋 <b>Tracked (${rows.length})</b>`, lines);
    } else if (cmd === '/remove') {
      const code = (rest[0] || '').toUpperCase();
      if (!code) return void (await sendMessage(chatId, '⚠️ Usage: <code>/remove &lt;code&gt;</code> (see /list)'));
      await sendMessage(chatId, removeByCode(code) ? `🗑️ Removed <code>${code}</code>.` : `Not found: <code>${code}</code>`);
    } else if (cmd === '/setprice') {
      const code = (rest[0] || '').toUpperCase();
      const price = parseFloat((rest[1] || '').replace(/[^\d.]/g, ''));
      if (!code || !Number.isFinite(price)) return void (await sendMessage(chatId, '⚠️ Usage: <code>/setprice &lt;code&gt; &lt;price&gt;</code>'));
      await sendMessage(chatId, setTarget(code, price) ? `🎯 Target for <code>${code}</code> set to ${formatPrice(price)}.` : `Not found: <code>${code}</code>`);
    } else if (cmd === '/hot') {
      const code = (rest[0] || '').toUpperCase();
      if (!code) return void (await sendMessage(chatId, '⚠️ Usage: <code>/hot &lt;code&gt;</code> (see /list)'));
      if (!setHot(code, true)) return void (await sendMessage(chatId, `Not found: <code>${code}</code>`));
      const n = countHot();
      const warn = n > HOT_LIMIT ? `\n\n⚠️ ${n} items are hot — beyond ~${HOT_LIMIT} the fast sweep may not finish in time and raises block risk. Consider /unhot on a few.` : '';
      await sendMessage(chatId, `🔥 <code>${code}</code> is now fast-polled (every couple of minutes).${warn}`);
    } else if (cmd === '/unhot') {
      const code = (rest[0] || '').toUpperCase();
      if (!code) return void (await sendMessage(chatId, '⚠️ Usage: <code>/unhot &lt;code&gt;</code>'));
      await sendMessage(chatId, setHot(code, false) ? `✅ <code>${code}</code> back to the normal check.` : `Not found: <code>${code}</code>`);
    } else if (cmd === '/check') {
      await sendMessage(chatId, '🔎 Checking all products…');
      const n = await checkAll({ alertChatId });
      await sendMessage(chatId, `✅ Done. ${n} alert(s) sent.`);
    } else if (pendingTarget.has(chatId) && /^[\d,.]+$/.test(text)) {
      // Bare number = target-price reply to a preceding /add.
      const code = pendingTarget.get(chatId);
      const price = parseFloat(text.replace(/[^\d.]/g, ''));
      if (Number.isFinite(price)) {
        setTarget(code, price);
        pendingTarget.delete(chatId);
        await sendMessage(chatId, `🎯 Target for <code>${code}</code> set to ${formatPrice(price)}.\nI'll alert the group on a drop or when it's at/below target.`);
      }
    } else if (cmd.startsWith('/')) {
      await sendMessage(chatId, 'Unknown command. Send /help for options.');
    }
  } catch (err) {
    await sendMessage(chatId, `❌ Error: ${err.message}`);
  }
}

const COMMANDS = [
  { command: 'add', description: 'Track a product: /add <url>' },
  { command: 'list', description: 'Show tracked products' },
  { command: 'remove', description: 'Stop tracking: /remove AMZ001' },
  { command: 'setprice', description: 'Set target price: /setprice AMZ001 999' },
  { command: 'hot', description: 'Fast-poll an item: /hot AMZ001' },
  { command: 'unhot', description: 'Stop fast-polling: /unhot AMZ001' },
  { command: 'check', description: 'Check all prices now' },
  { command: 'help', description: 'Show help' },
];

export async function runBot({ alertChatId } = {}) {
  // Keep the "/" command menu in sync on every startup (incl. fresh deploys).
  await setMyCommands(COMMANDS).catch((e) => console.error('setMyCommands failed:', e.message));

  let offset = 0;
  // Drop any backlog accumulated while the bot was down.
  const backlog = await getUpdates(-1, 0).catch(() => []);
  if (backlog.length) offset = backlog[backlog.length - 1].update_id + 1;

  console.log('Bot polling started.');
  for (;;) {
    try {
      const updates = await getUpdates(offset, 30);
      for (const u of updates) {
        offset = u.update_id + 1;
        await handleUpdate(u, { alertChatId });
      }
    } catch (err) {
      console.error('poll error:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
