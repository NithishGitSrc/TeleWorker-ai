import { handleChat } from "./agent.js";
import { createReminderService } from "./reminder-service.js";
import { ReminderScheduler } from "./reminders.js";
import { answerTelegramCallback, sendTelegram } from "./telegram.js";

export { ReminderScheduler };

function missingBindings(env, names) {
  const missing = names.filter((name) => !env[name]);
  if (!env.DOT_MEMORY) missing.push("DOT_MEMORY");
  return missing;
}

async function handleCallbackQuery(callback, env) {
  if (!env.REMINDER_SCHEDULER) {
    await answerTelegramCallback(env, callback.id, "Buttons are temporarily unavailable");
    return new Response("OK");
  }

  const chatId = callback.message?.chat?.id;
  if (String(chatId) !== env.MY_CHAT_ID || typeof callback.data !== "string") {
    await answerTelegramCallback(env, callback.id, "This button is not available");
    return new Response("OK");
  }

  const reminders = createReminderService(env, chatId);
  try {
    const result = await reminders.handleButton(callback.data);
    if (result.action === "quick_reply") {
      await answerTelegramCallback(env, callback.id);
      const reply = await handleChat(env, result.text, reminders);
      await sendTelegram(env, chatId, reply.text, reply.replyMarkup);
    } else {
      await answerTelegramCallback(env, callback.id, result.message || "Done");
    }
    return new Response("OK");
  } catch (error) {
    await answerTelegramCallback(env, callback.id, "This button is no longer available");
    throw error;
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") return new Response("Dot Running");
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "GET, POST" }
      });
    }

    const missing = missingBindings(env, [
      "WEBHOOK_SECRET",
      "MY_CHAT_ID",
      "TELEGRAM_BOT_TOKEN",
      "OPENROUTER_API_KEY"
    ]);
    if (missing.length) {
      console.error("Worker configuration is incomplete:", missing.join(", "));
      return new Response("Service Unavailable", { status: 503 });
    }

    const secretHeader = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
    if (secretHeader !== env.WEBHOOK_SECRET) {
      return new Response("Unauthorized", { status: 401 });
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return new Response("Invalid JSON", { status: 400 });
    }

    if (!update || typeof update !== "object" || Array.isArray(update)) {
      return new Response("Invalid Telegram update", { status: 400 });
    }

    if (update.callback_query) {
      try {
        return await handleCallbackQuery(update.callback_query, env);
      } catch (error) {
        console.error(
          "Telegram button processing failed:",
          error instanceof Error ? error.message : "Unknown error"
        );
        return new Response("Internal Server Error", { status: 500 });
      }
    }

    const msg = update.message;

    if (typeof msg?.text !== "string" || msg.chat?.id == null) {
      return new Response("OK");
    }

    try {
      if (String(msg.chat.id) !== env.MY_CHAT_ID) return new Response("OK");
      if (!env.REMINDER_SCHEDULER) {
        console.error("Worker configuration is incomplete: REMINDER_SCHEDULER");
        return new Response("Service Unavailable", { status: 503 });
      }

      const reminders = createReminderService(env, msg.chat.id);
      const reply = await handleChat(env, msg.text, reminders);
      await sendTelegram(env, msg.chat.id, reply.text, reply.replyMarkup);
      return new Response("OK");
    } catch (error) {
      console.error(
        "Telegram webhook processing failed:",
        error instanceof Error ? error.message : "Unknown error"
      );
      return new Response("Internal Server Error", { status: 500 });
    }
  }
};
