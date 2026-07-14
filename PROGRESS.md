# Project progress & decisions

A running log of what's built, what's deployed, and open decisions — so work can resume easily.

## Status: LIVE ✅
Always-on Telegram bot (`@DealWatchHQBot`) tracking Amazon.in + Flipkart prices/stock for a shared family group, running 24/7 on a free Oracle Always-Free VM.

## Architecture
- **Node 20, ESM.** Long-polling Telegram bot (no webhook/server) + a price-check timer, in one process.
- **SQLite** (`data/tracker.db`) shared watchlist.
- **Scrapers:** `fetch` + `cheerio`. Amazon = direct. Flipkart = via **ScraperAPI** proxy (Flipkart 529-blocks datacenter IPs).
- Modules: `bot.js` (commands), `checker.js` (sweep + alerts), `db.js`, `telegram.js`, `scrapers/{amazon,flipkart,http,index}.js`, `index.js`.

## Features
- Commands: `/add /list /remove /setprice /hot /unhot /check /help`. `/add` accepts short links (amzn.to / fkrt.cc) too.
- Two sweeps: **main** (all products, `CHECK_INTERVAL_MIN`=15) + **hot list** (🔥 items, `HOT_INTERVAL_MIN`=2).
- Alerts (to the group): every **price drop** (target = highlight, not gate), **back-in-stock** / **out-of-stock** transitions.
- `/list` names are clickable product links.

## Deployment (Oracle Cloud, Always Free, Mumbai)
- Shape **VM.Standard.E2.1.Micro** (1 GB; ARM A1 was out of capacity). VCN `pt-vcn` (public subnet + IGW).
- Public IP **80.225.223.52**, user `ubuntu`, key `~/Downloads/ssh-key-2026-07-11.key`.
- systemd service **`tracker`**. Logs: `journalctl -u tracker -f`.
- **Update flow:** push from Mac → `ssh … 'cd ~/price-tracker && git pull && npm ci --omit=dev && sudo systemctl restart tracker'`.
- TODO: upgrade Oracle account to **Pay-As-You-Go** (still ₹0) to avoid idle-VM reclamation.

## Gotchas
- Only ONE instance may poll the bot token (two = Telegram 409). Don't run local `npm start` while the VM runs.
- Flipkart **stock** is unreliable from static HTML (conservative: price present ⇒ in stock). Amazon stock (`#availability`) is reliable.
- ScraperAPI free tier ≈ 1,000 req/month → Flipkart items only; keep them few; never `/hot` a Flipkart item.

## Open decision: per-pincode availability (pincode 136118, e.g. PS5)
**Goal:** alert when an item is in stock AND deliverable to 136118.

**Finding:** not feasible reliably on the current free setup. Per-pincode isn't in page HTML — it's an anti-bot-protected browser/session flow:
- **Amazon** glow `address-change` is WASM-signed (`csd-key`) → replay 200s but silently ignores the pincode.
- **Flipkart** sets pincode at session level (`2.rome.api.flipkart.com/4/user/state` + geocode/address flow) tied to session tokens — no simple product+pincode API.

**Requirement:** a real browser from a residential IP.

| Path | Cost | Notes |
|---|---|---|
| Own always-on device (laptop/Pi) + Playwright | ₹0/mo | User has none; 1 GB VM can't run Chromium |
| Spare Android + Termux | ₹0/mo | Residential + free, but no browser → pincode still fragile |
| Paid hosted-browser API (ScrapingBee/Bright Data) | ~₹4,200/mo floor | Browser runs on their servers; works on current VM |
| Free national restock alerts + manual pincode check | ₹0 | Pragmatic fallback |

**Next step (paused):** test **ScrapingBee "Flavor A"** — one `js_scenario` call (render_js + fill/click/wait) that sets 136118 in a hosted browser and returns serviceability. Validate on the **free trial (~1,000 credits)** before paying. Waiting on: a **ScrapingBee trial API key** to build + run the scenario (Flipkart PS5 first). Cheapest paid = Freelance $49.99/mo; Bright Data PAYG is a cheaper alt for 1 item.
