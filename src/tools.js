export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "add_reminder",
      description: "ONLY call this when the user explicitly asks to create a NEW reminder or task.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "What to remind the user about" },
          due_iso: { type: "string", description: "Due time in ISO 8601 format (+05:30 IST offset)" }
        },
        required: ["title", "due_iso"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "complete_tasks",
      description: "Mark tasks as completed/done when the user says 'done', 'completed', or 'clear'.",
      parameters: {
        type: "object",
        properties: {
          task_ids: {
            type: "array",
            items: { type: "number" },
            description: "Task IDs to mark done, or empty array [] to mark ALL open/sent tasks done."
          }
        },
        required: ["task_ids"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web for current information or when the user asks you to find sources.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to search for" }
        },
        required: ["query"]
      }
    }
  }
];

export async function executeTool(call, env, tasks) {
  if (typeof call?.function?.name !== "string" || typeof call.function.arguments !== "string") {
    throw new Error("Invalid tool call");
  }

  const args = JSON.parse(call.function.arguments);
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Tool arguments must be an object");
  }

  switch (call.function.name) {
    case "add_reminder": {
      if (typeof args.title !== "string" || !args.title.trim()) {
        throw new Error("add_reminder requires a non-empty title");
      }
      const dueTimestamp = Date.parse(args.due_iso);
      if (!Number.isFinite(dueTimestamp)) {
        throw new Error("add_reminder requires a valid due_iso date");
      }

      tasks.push({
        id: Date.now() + Math.floor(Math.random() * 1000),
        title: args.title.trim(),
        dueIso: args.due_iso,
        dueTimestamp,
        status: "pending"
      });
      await env.DOT_MEMORY.put("tasks", JSON.stringify(tasks));
      return { status: "saved", title: args.title.trim(), due_iso: args.due_iso };
    }

    case "complete_tasks": {
      if (!Array.isArray(args.task_ids) || !args.task_ids.every(Number.isFinite)) {
        throw new Error("complete_tasks requires an array of numeric task IDs");
      }
      let count = 0;
      for (const task of tasks) {
        if (task.status !== "done" && (args.task_ids.length === 0 || args.task_ids.includes(task.id))) {
          task.status = "done";
          count++;
        }
      }
      await env.DOT_MEMORY.put("tasks", JSON.stringify(tasks));
      return { status: "completed", count };
    }

    case "web_search": {
      if (typeof args.query !== "string" || !args.query.trim()) {
        throw new Error("web_search requires a non-empty query");
      }
      if (!env.TAVILY_API_KEY) {
        throw new Error("TAVILY_API_KEY is not configured");
      }

      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.TAVILY_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ query: args.query.trim(), max_results: 5, include_answer: true })
      });
      if (!response.ok) {
        throw new Error(`Tavily search failed with status ${response.status}`);
      }

      const data = await response.json();
      if (!data || !Array.isArray(data.results)) {
        throw new Error("Tavily returned an invalid response");
      }
      return {
        answer: data.answer || null,
        results: data.results.map(({ title, url, content }) => ({ title, url, content }))
      };
    }

    default:
      throw new Error(`Unknown tool: ${call.function.name}`);
  }
}
