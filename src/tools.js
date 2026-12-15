export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "offer_inline_buttons",
      description: "Offer up to four useful contextual Telegram inline buttons when they make the reply easier to act on. Choose button labels and actions based on the conversation. Quick replies send their text back to Dot. Task actions only work on current open task IDs; snooze is only for tasks with reminders.",
      parameters: {
        type: "object",
        properties: {
          buttons: {
            type: "array",
            minItems: 1,
            maxItems: 4,
            items: {
              type: "object",
              properties: {
                label: { type: "string", description: "Short label shown on the button" },
                action: {
                  type: "string",
                  enum: ["quick_reply", "complete_task", "snooze_10m"]
                },
                text: { type: "string", description: "Text sent to Dot for a quick reply" },
                taskId: { type: "string", description: "ID of an open task from the current task list" }
              },
              required: ["label", "action"]
            }
          }
        },
        required: ["buttons"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "add_task",
      description: "Create a task without scheduling a reminder when the user asks to remember or track something but gives no reminder time.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "What the user needs to do" }
        },
        required: ["title"]
      }
    }
  },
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
            items: { type: "string" },
            description: "Task IDs to mark done, or empty array [] to mark ALL open tasks done."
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

export async function executeTool(call, env, reminders) {
  if (typeof call?.function?.name !== "string" || typeof call.function.arguments !== "string") {
    throw new Error("Invalid tool call");
  }

  const args = JSON.parse(call.function.arguments);
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw new Error("Tool arguments must be an object");
  }

  switch (call.function.name) {
    case "offer_inline_buttons": {
      return await reminders.createButtons(args.buttons);
    }

    case "add_task": {
      if (typeof args.title !== "string" || !args.title.trim()) {
        throw new Error("add_task requires a non-empty title");
      }

      return await reminders.addTask(args.title.trim());
    }

    case "add_reminder": {
      if (typeof args.title !== "string" || !args.title.trim()) {
        throw new Error("add_reminder requires a non-empty title");
      }
      if (typeof args.due_iso !== "string" || !Number.isFinite(Date.parse(args.due_iso))) {
        throw new Error("add_reminder requires a valid due_iso date");
      }

      return await reminders.addReminder(args.title.trim(), args.due_iso);
    }

    case "complete_tasks": {
      if (!Array.isArray(args.task_ids) || !args.task_ids.every((id) => typeof id === "string" && id)) {
        throw new Error("complete_tasks requires an array of task IDs");
      }
      return await reminders.completeTasks(args.task_ids);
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
