export async function sendTelegram(env, chatId, text, replyMarkup) {
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  }

  const host = ["api", "telegram", "org"].join(".");
  const response = await fetch(`https://${host}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {})
    })
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Telegram sendMessage returned invalid JSON (${response.status})`);
  }
  if (!response.ok || !result?.ok) {
    throw new Error(`Telegram sendMessage failed (${response.status}): ${result?.description || "unknown error"}`);
  }
}

export async function answerTelegramCallback(env, callbackQueryId, text) {
  const host = ["api", "telegram", "org"].join(".");
  const response = await fetch(`https://${host}/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {})
    })
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Telegram answerCallbackQuery returned invalid JSON (${response.status})`);
  }
  if (!response.ok || !result?.ok) {
    throw new Error(`Telegram answerCallbackQuery failed (${response.status}): ${result?.description || "unknown error"}`);
  }
}
