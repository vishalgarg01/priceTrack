import { runBot } from './bot.js';
import { checkAll } from './checker.js';

const ALERT_CHAT_ID = process.env.ALERT_CHAT_ID;
const CHECK_INTERVAL_MIN = parseInt(process.env.CHECK_INTERVAL_MIN || '15', 10);

if (!ALERT_CHAT_ID) {
  console.warn('⚠️  ALERT_CHAT_ID not set — price alerts will not be broadcast to a group.');
}

let checking = false;
async function runCheck() {
  if (checking) {
    console.log('Previous check still running — skipping this tick.');
    return;
  }
  checking = true;
  try {
    const n = await checkAll({ alertChatId: ALERT_CHAT_ID });
    console.log(`Price check complete — ${n} alert(s) sent.`);
  } catch (err) {
    console.error('checkAll error:', err.message);
  } finally {
    checking = false;
  }
}

// First sweep shortly after boot, then every CHECK_INTERVAL_MIN minutes.
setTimeout(runCheck, 10_000);
setInterval(runCheck, CHECK_INTERVAL_MIN * 60_000);

console.log(`Price tracker starting. Checking every ${CHECK_INTERVAL_MIN} min.`);
runBot({ alertChatId: ALERT_CHAT_ID }).catch((err) => {
  console.error('Bot crashed:', err);
  process.exit(1);
});
