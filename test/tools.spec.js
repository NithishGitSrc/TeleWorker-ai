import { describe, expect, it, vi } from "vitest";
import { executeTool } from "../src/tools.js";

function toolCall(name, args) {
  return { function: { name, arguments: JSON.stringify(args) } };
}

describe("tool execution", () => {
  it("rejects reminders with invalid dates without persisting them", async () => {
    const put = vi.fn();
    const tasks = [];

    await expect(executeTool(
      toolCall("add_reminder", { title: "Call back", due_iso: "not-a-date" }),
      { DOT_MEMORY: { put } },
      tasks
    )).rejects.toThrow("valid due_iso");

    expect(tasks).toHaveLength(0);
    expect(put).not.toHaveBeenCalled();
  });

  it("persists a valid reminder with a parsed timestamp", async () => {
    const put = vi.fn();
    const tasks = [];

    const result = await executeTool(
      toolCall("add_reminder", { title: "  Call back  ", due_iso: "2026-12-17T10:00:00+05:30" }),
      { DOT_MEMORY: { put } },
      tasks
    );

    expect(result).toMatchObject({ status: "saved", title: "Call back" });
    expect(Number.isFinite(tasks[0].dueTimestamp)).toBe(true);
    expect(put).toHaveBeenCalledWith("tasks", JSON.stringify(tasks));
  });
});
