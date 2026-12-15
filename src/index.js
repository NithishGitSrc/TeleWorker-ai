import { handleChat } from "./agent.js";
import { sendTelegram } from "./telegram.js";

function missingBindings(env, names) {
  const missing = names.filter((name) => !env[name]);
  if (!env.DOT_MEMORY) missing.push("DOT_MEMORY");
  return missing;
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

    const msg = update.message;

    if (typeof msg?.text !== "string" || msg.chat?.id == null) {
      return new Response("OK");
    }

    try {
      if (String(msg.chat.id) !== env.MY_CHAT_ID) return new Response("OK");

      const reply = await handleChat(env, msg.text);
      await sendTelegram(env, msg.chat.id, reply);
      return new Response("OK");
    } catch (error) {
      console.error(
        "Telegram webhook processing failed:",
        error instanceof Error ? error.message : "Unknown error"
      );
      return new Response("Internal Server Error", { status: 500 });
    }
  },

  async scheduled(_event, env) {
    const missing = missingBindings(env, ["MY_CHAT_ID", "TELEGRAM_BOT_TOKEN"]);
    if (missing.length) {
      throw new Error(`Worker configuration is incomplete: ${missing.join(", ")}`);
    }

    const tasks = JSON.parse((await env.DOT_MEMORY.get("tasks")) || "[]");
    const now = Date.now();
    let updated = false;

    for (const task of tasks) {
      if (task.status === "pending" && now >= task.dueTimestamp) {
        await sendTelegram(env, env.MY_CHAT_ID, `🔵 Dot Reminder:\n${task.title}`);
        task.status = "sent";
        updated = true;
      }
    }

    if (updated) {
      await env.DOT_MEMORY.put("tasks", JSON.stringify(tasks));
    }
  }
};
