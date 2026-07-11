const API = 'https://api.telegram.org';

function token() {
  const t = process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new Error('TELEGRAM_BOT_TOKEN not set');
  return t;
}

async function call(method, params, { get = false } = {}) {
  const url = `${API}/bot${token()}/${method}`;
  const res = get
    ? await fetch(`${url}?${new URLSearchParams(params)}`, {
        // long-poll: allow a bit more than the Telegram-side timeout
        signal: AbortSignal.timeout(((Number(params.timeout) || 0) + 15) * 1000),
      })
    : await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(params),
      });
  const data = await res.json();
  if (!data.ok) throw new Error(`Telegram ${method} failed: ${data.error_code} ${data.description}`);
  return data.result;
}

export async function sendMessage(chatId, text, extra = {}) {
  return call('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  });
}

// Send a header + many lines, split across messages to respect Telegram's 4096-char limit.
export async function sendLines(chatId, header, lines) {
  let buf = header ? header + '\n\n' : '';
  for (const line of lines) {
    if (buf.length + line.length + 1 > 3800) {
      await sendMessage(chatId, buf);
      buf = '';
    }
    buf += line + '\n';
  }
  if (buf.trim()) await sendMessage(chatId, buf);
}

export async function getUpdates(offset, timeout = 30) {
  return call('getUpdates', { offset, timeout }, { get: true });
}

// Register the "/" autocomplete + Menu-button command list shown in Telegram.
export async function setMyCommands(commands) {
  return call('setMyCommands', { commands });
}
