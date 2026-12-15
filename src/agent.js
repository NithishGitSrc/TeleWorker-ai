import OpenAI from "openai";
import { TOOL_DEFINITIONS, executeTool } from "./tools.js";

const MAX_TOOL_ROUNDS = 5;

export async function handleChat(env, userText) {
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

  const tasks = JSON.parse((await env.DOT_MEMORY.get("tasks")) || "[]");
  const history = JSON.parse((await env.DOT_MEMORY.get("history")) || "[]");

  const messages = [
    {
      role: "system",
      content: `You are Dot, an always-on personal assistant based in Chennai, India. Current time: ${nowIST} (IST, +05:30).
Current tasks: ${JSON.stringify(tasks)}
Rules:
- Use web_search for current information or when the user asks you to search/find sources, and cite the returned source URLs.
- If a tool reports an error, explain that it failed and do not invent results.
- Use add_reminder ONLY for new reminders/tasks.
- Use complete_tasks when marking tasks done.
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
  while (choice.tool_calls?.length && toolRounds < MAX_TOOL_ROUNDS) {
    toolRounds++;
    messages.push(choice);

    for (const call of choice.tool_calls) {
      const toolResult = await executeTool(call, env, tasks);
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

  return replyText;
}
