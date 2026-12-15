export async function sendTelegram(env, chatId, text) {
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  }

  const host = ["api", "telegram", "org"].join(".");
  const response = await fetch(`https://${host}/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text })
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
