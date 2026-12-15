import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

const webhookHeader = "X-Telegram-Bot-Api-Secret-Token";

function createEnv(overrides = {}) {
  return {
    WEBHOOK_SECRET: "test-secret",
    MY_CHAT_ID: "123",
    TELEGRAM_BOT_TOKEN: "test-token",
    OPENROUTER_API_KEY: "test-key",
    DOT_MEMORY: { get: async () => null, put: async () => {} },
    ...overrides
  };
}

function createRequest(body, secret = "test-secret") {
  return new Request("https://worker.test/", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [webhookHeader]: secret
    },
    body
  });
}

describe("Worker fetch handler", () => {
  it("reports health on GET", async () => {
    const response = await worker.fetch(new Request("https://worker.test/"), createEnv());

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("Dot Running");
  });

  it("rejects unsupported methods", async () => {
    const response = await worker.fetch(
      new Request("https://worker.test/", { method: "PUT" }),
      createEnv()
    );

    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, POST");
  });

  it("fails closed when the webhook secret is not configured", async () => {
    const response = await worker.fetch(
      createRequest(JSON.stringify({ update_id: 1 })),
      createEnv({ WEBHOOK_SECRET: "" })
    );

    expect(response.status).toBe(503);
  });

  it("rejects an incorrect webhook secret", async () => {
    const response = await worker.fetch(
      createRequest(JSON.stringify({ update_id: 1 }), "wrong-secret"),
      createEnv()
    );

    expect(response.status).toBe(401);
  });

  it("returns a client error for malformed JSON", async () => {
    const response = await worker.fetch(createRequest("{"), createEnv());

    expect(response.status).toBe(400);
  });

  it("ignores updates that do not contain a text message", async () => {
    const response = await worker.fetch(
      createRequest(JSON.stringify({ update_id: 1, callback_query: {} })),
      createEnv()
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("OK");
  });

  it("ignores messages from other chats", async () => {
    const response = await worker.fetch(
      createRequest(JSON.stringify({
        update_id: 1,
        message: { text: "hello", chat: { id: 456 } }
      })),
      createEnv()
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("OK");
  });
});
