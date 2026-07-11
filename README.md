# price-tracker

A free, always-on **Telegram bot** that tracks **Amazon.in** and **Flipkart**
prices for your family. Everyone manages one shared watchlist from chat
(`/add`, `/list`, `/remove`, `/setprice`), and price alerts are broadcast to a
family group. Runs 24×7 on an Oracle Cloud Always-Free VM at ₹0.

## How it works

```
                 ┌─────────────── one always-on Node process ───────────────┐
Telegram  ⇄  bot listener (long-poll)          price-check timer (every 15m)
users        └ /add /list /remove /setprice     └ scrape each product
                        │                              │
                        ▼                              ▼
                   SQLite (data/tracker.db)      alert → family group
```

- **Watchlist + prices:** SQLite (`data/tracker.db`). Shared across all users.
- **Scraping:** plain `fetch` + `cheerio` (no headless browser). Amazon captchas
  are intermittent, so scrapes retry with a rotating user-agent.
- **Alerts** go to one group chat (`ALERT_CHAT_ID`); command replies go back to
  whoever sent the command.

## What you need

| | Required? | Why |
|---|---|---|
| **Telegram account** | ✅ Yes | To create the bot via @BotFather and to receive alerts. |
| **Amazon / Flipkart accounts** | ❌ No | It only reads public product pages. |
| **Oracle Cloud account** | ✅ Yes (for free 24×7) | Hosts the always-on process. |

---

## 1. Create the Telegram bot

1. Message **@BotFather** → `/newbot` → pick a name + username → copy the
   **bot token** (`123456789:AA...`).
2. Recommended so the bot works smoothly in groups: BotFather → `/setprivacy` →
   select your bot → **Disable**.

## 2. Create the alert group and get its chat ID

1. Create a Telegram **group** (e.g. "Family Deals") and **add your bot** to it.
2. In the group, send `/start@your_bot_username`.
3. Open in a browser (paste your token):
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
4. Find `"chat":{"id":-100...}` — the **negative** number is your `ALERT_CHAT_ID`.

## 3. Provision the free VM (Oracle Cloud Always Free)

1. Create an Oracle Cloud account → **Compute → Instances → Create Instance**.
2. Shape: an **Always Free-eligible** shape (Ampere ARM `VM.Standard.A1.Flex`
   with 1 OCPU / 6 GB is plenty; the AMD `E2.1.Micro` also works). Image: Ubuntu.
3. Save the SSH key, create, and note the public IP.
4. **Avoid idle-reclamation:** Oracle reclaims *idle* Always-Free VMs. The
   reliable fix is to **upgrade the account to Pay-As-You-Go** — you still pay
   ₹0 as long as you stay within Always-Free limits, but PAYG instances are
   exempt from reclamation.

## 4. Deploy

SSH in (`ssh ubuntu@<IP>`), then:

```bash
# Node 20 + build tools (build tools cover better-sqlite3 if no prebuilt binary)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs build-essential git

git clone <your-repo-url> price-tracker && cd price-tracker
npm ci --omit=dev

cp .env.example .env
nano .env          # paste TELEGRAM_BOT_TOKEN and ALERT_CHAT_ID

# run it 24/7 under systemd (auto-restarts on crash/reboot)
sudo cp deploy/tracker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tracker
journalctl -u tracker -f    # watch the logs
```

That's it — the bot is live. Send it `/start` in Telegram.

---

## Using the bot

| Command | What it does |
|---|---|
| `/add <url>` | Track an Amazon.in/Flipkart product; then reply with a target price (or `/skip`). |
| `/list` | Show all tracked products with codes and prices. |
| `/remove <code>` | Stop tracking (e.g. `/remove AMZ001`). |
| `/setprice <code> <price>` | Set/adjust a target price. |
| `/check` | Force an immediate price check. |
| `/help` | Show commands. |

**Alerts fire when** a price falls **at/below its target**, or **drops** vs the
previous check. No spam on unchanged prices.

## Run locally (for development)

```bash
npm install
cp .env.example .env   # fill in token + a chat id (your own DM id is fine)
npm start
```

## Configuration (`.env`)

| Variable | Meaning |
|---|---|
| `TELEGRAM_BOT_TOKEN` | From @BotFather. |
| `ALERT_CHAT_ID` | Group chat id where alerts broadcast (negative number). |
| `CHECK_INTERVAL_MIN` | Minutes between full price sweeps (default 15). |
| `DB_PATH` | SQLite file path (default `data/tracker.db`). |

## Maintenance notes

- **Flipkart selectors rotate.** Its CSS class names are obfuscated and change
  periodically. If a Flipkart price stops resolving, inspect the price element on
  a product page and update `PRICE_SELECTORS` in `src/scrapers/flipkart.js`
  (there's a `₹`-regex fallback that covers most breakages).
- **Amazon captchas** happen intermittently from datacenter IPs (the VM). The
  retry softens it, and a missed check is retried next sweep. If Amazon fails
  *most* sweeps, raise `CHECK_INTERVAL_MIN` or add a proxy for Amazon only.
- **~100 products:** a full sweep takes several minutes (polite delays between
  requests). Keep `CHECK_INTERVAL_MIN` comfortably above the sweep time; the
  checker skips a tick if the previous sweep is still running.
