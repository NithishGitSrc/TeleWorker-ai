async function schedulerRequest(stub, path, { method = "GET", body } = {}) {
  const response = await stub.fetch(`https://reminder-scheduler${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Reminder scheduler returned invalid JSON (${response.status})`);
  }
  if (!response.ok) {
    throw new Error(result?.error || `Reminder scheduler failed (${response.status})`);
  }
  return result;
}

export function createReminderService(env, chatId) {
  const namespace = env.REMINDER_SCHEDULER;
  if (!namespace) throw new Error("REMINDER_SCHEDULER binding is not configured");

  const stub = namespace.get(namespace.idFromName(String(chatId)));
  const normalizedChatId = String(chatId);

  return {
    listTasks: () => schedulerRequest(stub, "/tasks"),
    addTask: (title) => schedulerRequest(stub, "/tasks", {
      method: "POST",
      body: { title, chatId: normalizedChatId }
    }),
    addReminder: (title, dueIso) => schedulerRequest(stub, "/reminders", {
      method: "POST",
      body: { title, dueIso, chatId: normalizedChatId }
    }),
    createButtons: (buttons) => schedulerRequest(stub, "/buttons", {
      method: "POST",
      body: { buttons }
    }),
    handleButton: (callbackData) => schedulerRequest(
      stub,
      `/buttons/${encodeURIComponent(callbackData)}`,
      { method: "POST", body: {} }
    ),
    completeTasks: (taskIds) => schedulerRequest(stub, "/tasks/complete", {
      method: "POST",
      body: { taskIds }
    })
  };
}
