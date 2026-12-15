import OpenAI from "openai";
import { TOOL_DEFINITIONS, executeTool } from "./tools.js";

const MAX_TOOL_ROUNDS = 5;

export async function handleChat(env, userText, reminders) {
  const openrouter = new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: env.OPENROUTER_API_KEY,
    defaultHeaders: {
      "HTTP-Referer": "https://workers.dev",
      "X-Title": "Dot Clone"
    }
  });

  const model = env.OPENROUTER_MODEL || "openai/gpt-4o-mini";
  const nowIST = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "full",
    timeStyle: "short"
  });

  const tasks = await reminders.listTasks();
  const history = JSON.parse((await env.DOT_MEMORY.get("history")) || "[]");

  const messages = [
    {
      role: "system",
      content: `You are Dot, an always-on personal assistant based in Chennai, India. Current time: ${nowIST} (IST, +05:30).
Current open tasks and reminder delivery status: ${JSON.stringify(tasks)}
Rules:
- Use web_search for current information or when the user asks you to search/find sources, and cite the returned source URLs.
- If a tool reports an error, explain that it failed and do not invent results.
- Use add_task for a new task without a reminder time.
- Use add_reminder when the user asks to be reminded at a specific time.
- Use complete_tasks when marking tasks done.
- A sent reminder does not mean its task is completed.
- Offer contextual inline buttons when they make a reply easier to act on; prefer quick replies for follow-up choices. Only use task IDs shown in the current task list, and only offer snooze for a task with a reminder.
- Keep replies concise and helpful.`
    },
    ...history.slice(-6),
    { role: "user", content: userText }
  ];

  const complete = () => openrouter.chat.completions.create({
    model,
    messages,
    tools: TOOL_DEFINITIONS
  });
  let response = await complete();
  let choice = response.choices?.[0]?.message;
  if (!choice) throw new Error("OpenRouter returned no assistant message");

  let toolRounds = 0;
  let inlineKeyboard;
  while (choice.tool_calls?.length && toolRounds < MAX_TOOL_ROUNDS) {
    toolRounds++;
    messages.push(choice);

    for (const call of choice.tool_calls) {
      const toolResult = await executeTool(call, env, reminders);
      if (call.function.name === "offer_inline_buttons") {
        inlineKeyboard = toolResult.inline_keyboard;
      }
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(toolResult)
      });
    }

    response = await complete();
    choice = response.choices?.[0]?.message;
    if (!choice) throw new Error("OpenRouter returned no assistant message");
  }

  if (choice.tool_calls?.length) {
    throw new Error(`OpenRouter exceeded the ${MAX_TOOL_ROUNDS}-round tool limit`);
  }

  const replyText = choice.content || "Done.";
  history.push({ role: "user", content: userText }, { role: "assistant", content: replyText });
  await env.DOT_MEMORY.put("history", JSON.stringify(history.slice(-10)));

  return {
    text: replyText,
    replyMarkup: inlineKeyboard ? { inline_keyboard: inlineKeyboard } : undefined
  };
}
