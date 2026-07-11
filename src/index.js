import { runBot } from './bot.js';
import { checkAll } from './checker.js';

const ALERT_CHAT_ID = process.env.ALERT_CHAT_ID;
const CHECK_INTERVAL_MIN = parseInt(process.env.CHECK_INTERVAL_MIN || '15', 10);
const HOT_INTERVAL_MIN = parseFloat(process.env.HOT_INTERVAL_MIN || '2');

if (!ALERT_CHAT_ID) {
  console.warn('⚠️  ALERT_CHAT_ID not set — price alerts will not be broadcast to a group.');
}

// Two independent sweeps share these flags so they never run concurrently
// (which would double-scrape and risk duplicate alerts).
let mainRunning = false;
let hotRunning = false;

async function runMainCheck() {
  if (mainRunning) {
    console.log('Main sweep still running — skipping this tick.');
    return;
  }
  mainRunning = true;
  try {
    const n = await checkAll({ alertChatId: ALERT_CHAT_ID });
    console.log(`Main check complete — ${n} alert(s) sent.`);
  } catch (err) {
    console.error('main checkAll error:', err.message);
  } finally {
    mainRunning = false;
  }
}

async function runHotCheck() {
  // Skip if either sweep is active — the main sweep already covers hot items.
  if (hotRunning || mainRunning) return;
  hotRunning = true;
  try {
    const n = await checkAll({ alertChatId: ALERT_CHAT_ID, onlyHot: true });
    if (n) console.log(`Hot check — ${n} alert(s) sent.`);
  } catch (err) {
    console.error('hot checkAll error:', err.message);
  } finally {
    hotRunning = false;
  }
}

// Main sweep: all products, slow cadence. First run shortly after boot.
setTimeout(runMainCheck, 10_000);
setInterval(runMainCheck, CHECK_INTERVAL_MIN * 60_000);

// Hot sweep: only flagged items, fast cadence.
setInterval(runHotCheck, Math.max(30_000, HOT_INTERVAL_MIN * 60_000));

console.log(
  `Price tracker starting. Main check every ${CHECK_INTERVAL_MIN} min, hot check every ${HOT_INTERVAL_MIN} min.`
);
runBot({ alertChatId: ALERT_CHAT_ID }).catch((err) => {
  console.error('Bot crashed:', err);
  process.exit(1);
});
