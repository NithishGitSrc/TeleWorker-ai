import { sendTelegram } from "./telegram.js";

const STATE_KEY = "reminder-state";
const CALLBACK_TTL_MS = 24 * 60 * 60 * 1000;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function nextAlarmTime(state) {
  const taskStatus = new Map(state.tasks.map((task) => [task.id, task.status]));
  const dueTimes = state.reminders
    .filter((reminder) => (
      reminder.status === "scheduled" &&
      taskStatus.get(reminder.taskId) === "open"
    ))
    .map((reminder) => reminder.nextAttemptAt ?? reminder.dueAt);

  return dueTimes.length ? Math.min(...dueTimes) : null;
}

export class ReminderScheduler {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.queue = Promise.resolve();
  }

  runExclusive(operation) {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async readState() {
    const state = await this.state.storage.get(STATE_KEY);
    return state || { tasks: [], reminders: [] };
  }

  async writeState(state) {
    await this.state.storage.put(STATE_KEY, state);
    const nextAlarm = nextAlarmTime(state);
    if (nextAlarm === null) {
      await this.state.storage.deleteAlarm();
    } else {
      await this.state.storage.setAlarm(Math.max(Date.now(), nextAlarm));
    }
  }

  async fetch(request) {
    return this.runExclusive(() => this.handleRequest(request));
  }

  async handleRequest(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/tasks") {
      const state = await this.readState();
      const remindersById = new Map(state.reminders.map((reminder) => [reminder.id, reminder]));
      return jsonResponse(state.tasks
        .filter((task) => task.status === "open")
        .map((task) => ({ ...task, reminder: remindersById.get(task.reminderId) || null })));
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Invalid request body" }, 400);
    }

    if (url.pathname === "/reminders") {
      return this.addReminder(body);
    }
    if (url.pathname === "/tasks") {
      return this.addTask(body);
    }
    if (url.pathname === "/tasks/complete") {
      return this.completeTasks(body);
    }
    if (url.pathname === "/buttons") {
      return this.createButtons(body);
    }
    if (url.pathname.startsWith("/buttons/")) {
      return this.handleButton(url.pathname.slice("/buttons/".length));
    }

    return jsonResponse({ error: "Not found" }, 404);
  }

  async addTask({ title, chatId }) {
    if (typeof title !== "string" || !title.trim()) {
      return jsonResponse({ error: "A non-empty title is required" }, 400);
    }
    if (typeof chatId !== "string" || !chatId) {
      return jsonResponse({ error: "A chat ID is required" }, 400);
    }

    const state = await this.readState();
    if (state.chatId && state.chatId !== chatId) {
      return jsonResponse({ error: "Reminder scheduler chat ID mismatch" }, 409);
    }

    const task = {
      id: crypto.randomUUID(),
      title: title.trim(),
      status: "open",
      createdAt: Date.now()
    };

    state.chatId = chatId;
    state.tasks.push(task);
    await this.writeState(state);

    return jsonResponse({ status: "saved", task });
  }

  async addReminder({ title, dueIso, chatId }) {
    const dueAt = typeof dueIso === "string" ? Date.parse(dueIso) : NaN;
    if (typeof title !== "string" || !title.trim() || !Number.isFinite(dueAt)) {
      return jsonResponse({ error: "A non-empty title and valid due date are required" }, 400);
    }
    if (typeof chatId !== "string" || !chatId) {
      return jsonResponse({ error: "A chat ID is required" }, 400);
    }

    const state = await this.readState();
    if (state.chatId && state.chatId !== chatId) {
      return jsonResponse({ error: "Reminder scheduler chat ID mismatch" }, 409);
    }

    const taskId = crypto.randomUUID();
    const reminderId = crypto.randomUUID();
    const createdAt = Date.now();
    const task = {
      id: taskId,
      title: title.trim(),
      status: "open",
      createdAt,
      reminderId
    };
    const reminder = {
      id: reminderId,
      taskId,
      dueIso,
      dueAt,
      status: "scheduled",
      attempts: 0
    };

    state.chatId = chatId;
    state.tasks.push(task);
    state.reminders.push(reminder);
    await this.writeState(state);

    return jsonResponse({ status: "saved", task, reminder });
  }

  async completeTasks({ taskIds }) {
    if (!Array.isArray(taskIds) || !taskIds.every((id) => typeof id === "string" && id)) {
      return jsonResponse({ error: "taskIds must be an array of task IDs" }, 400);
    }

    const state = await this.readState();
    let completed = 0;
    let cancelledReminders = 0;

    for (const task of state.tasks) {
      if (task.status !== "open" || (taskIds.length && !taskIds.includes(task.id))) continue;

      task.status = "completed";
      task.completedAt = Date.now();
      completed++;

      const reminder = state.reminders.find((item) => item.id === task.reminderId);
      if (reminder?.status === "scheduled") {
        reminder.status = "cancelled";
        reminder.cancelledAt = Date.now();
        cancelledReminders++;
      }
    }

    await this.writeState(state);
    return jsonResponse({ status: "completed", count: completed, cancelledReminders });
  }

  buildKeyboard(state, buttons) {
    if (!Array.isArray(buttons) || buttons.length < 1 || buttons.length > 4) {
      return { error: "Between one and four buttons are required" };
    }

    const now = Date.now();
    const validatedButtons = [];

    for (const button of buttons) {
      if (!button || typeof button.label !== "string" || !button.label.trim() || button.label.length > 64) {
        return { error: "Each button needs a label of 1 to 64 characters" };
      }

      if (button.action === "quick_reply" && typeof button.text === "string" && button.text.trim()) {
        validatedButtons.push({ label: button.label.trim(), action: "quick_reply", text: button.text.trim() });
      } else if (button.action === "complete_task" || button.action === "snooze_10m") {
        const task = state.tasks.find((item) => item.id === button.taskId && item.status === "open");
        const reminder = task && state.reminders.find((item) => item.id === task.reminderId);
        if (!task || (
          button.action === "snooze_10m" &&
          (!reminder || !["scheduled", "sent"].includes(reminder.status))
        )) {
          return { error: "Button refers to an unavailable task or reminder" };
        }
        validatedButtons.push({ label: button.label.trim(), action: button.action, taskId: task.id });
      } else {
        return { error: "Unsupported button action" };
      }
    }

    state.callbacks = (state.callbacks || []).filter((callback) => callback.expiresAt > now);
    const keyboardButtons = validatedButtons.map((button) => {
      const callback = {
        ...button,
        token: crypto.randomUUID(),
        expiresAt: now + CALLBACK_TTL_MS
      };
      state.callbacks.push(callback);
      return { text: button.label, callback_data: `b:${callback.token}` };
    });

    state.callbacks = state.callbacks.slice(-500);
    return { inline_keyboard: [keyboardButtons] };
  }

  async createButtons({ buttons }) {
    const state = await this.readState();
    const keyboard = this.buildKeyboard(state, buttons);
    if (keyboard.error) {
      return jsonResponse({ error: keyboard.error }, 400);
    }

    await this.writeState(state);
    return jsonResponse(keyboard);
  }

  async handleButton(callbackData) {
    const token = callbackData.startsWith("b:") ? callbackData.slice(2) : "";
    const state = await this.readState();
    const callbackIndex = (state.callbacks || []).findIndex((item) => item.token === token);
    if (!token || callbackIndex === -1) {
      return jsonResponse({ error: "This button is no longer available" }, 410);
    }

    const [callback] = state.callbacks.splice(callbackIndex, 1);
    if (callback.expiresAt <= Date.now()) {
      await this.writeState(state);
      return jsonResponse({ error: "This button has expired" }, 410);
    }

    if (callback.action === "quick_reply") {
      await this.writeState(state);
      return jsonResponse({ action: "quick_reply", text: callback.text });
    }

    const task = state.tasks.find((item) => item.id === callback.taskId && item.status === "open");
    if (!task) {
      await this.writeState(state);
      return jsonResponse({ error: "This task is no longer open" }, 409);
    }

    if (callback.action === "complete_task") {
      task.status = "completed";
      task.completedAt = Date.now();
      const reminder = state.reminders.find((item) => item.id === task.reminderId);
      if (reminder?.status === "scheduled") {
        reminder.status = "cancelled";
        reminder.cancelledAt = Date.now();
      }
      await this.writeState(state);
      return jsonResponse({ action: "completed", message: `Completed: ${task.title}` });
    }

    if (callback.action === "snooze_10m") {
      const reminder = state.reminders.find((item) => item.id === task.reminderId);
      if (!reminder || !["scheduled", "sent"].includes(reminder.status)) {
        await this.writeState(state);
        return jsonResponse({ error: "This reminder can no longer be snoozed" }, 409);
      }
      reminder.status = "scheduled";
      reminder.dueAt = Date.now() + 10 * 60 * 1000;
      reminder.dueIso = new Date(reminder.dueAt).toISOString();
      reminder.attempts = 0;
      delete reminder.nextAttemptAt;
      delete reminder.sentAt;
      await this.writeState(state);
      return jsonResponse({ action: "snoozed", message: "Reminder snoozed for 10 minutes" });
    }

    await this.writeState(state);
    return jsonResponse({ error: "Unsupported button action" }, 400);
  }

  async alarm() {
    return this.runExclusive(() => this.processDueReminders());
  }

  async processDueReminders() {
    let state = await this.readState();
    const now = Date.now();
    const dueReminders = state.reminders.filter((reminder) => (
      reminder.status === "scheduled" &&
      (reminder.nextAttemptAt ?? reminder.dueAt) <= now
    ));

    for (const reminder of dueReminders) {
      const task = state.tasks.find((item) => item.id === reminder.taskId);
      if (!task || task.status !== "open") {
        reminder.status = "cancelled";
        reminder.cancelledAt = Date.now();
        await this.writeState(state);
        continue;
      }

      try {
        const keyboard = this.buildKeyboard(state, [
          { label: "✅ Done", action: "complete_task", taskId: task.id },
          { label: "⏰ Snooze 10 min", action: "snooze_10m", taskId: task.id }
        ]);
        if (keyboard.error) throw new Error(keyboard.error);
        await sendTelegram(
          this.env,
          state.chatId,
          `🔵 Dot Reminder:\n${task.title}`,
          keyboard
        );
        reminder.status = "sent";
        reminder.sentAt = Date.now();
        delete reminder.nextAttemptAt;
        delete reminder.lastError;
      } catch (error) {
        reminder.attempts++;
        reminder.nextAttemptAt = Date.now() + Math.min(
          2000 * (2 ** (reminder.attempts - 1)),
          60 * 60 * 1000
        );
        reminder.lastError = error instanceof Error ? error.message : "Unknown Telegram error";
        console.error(
          `Reminder ${reminder.id} delivery failed:`,
          reminder.lastError
        );
      }

      await this.writeState(state);
    }

    state = await this.readState();
    await this.writeState(state);
  }
}
