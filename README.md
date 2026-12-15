## TeleWorker AI ⚡

Your serverless, edge-hosted personal assistant inside Telegram.
Powered by Cloudflare Workers and OpenRouter, TeleWorker AI brings ChatGPT-style conversations, persistent memory, real-time web search, and smart scheduled reminders directly to your Telegram chat—with zero servers to manage.

## ✨ What It Can Do

- Natural AI Chat: Conversational responses and tool-calling powered by any OpenRouter-hosted LLM.
- Smart Tasks & Reminders: Create standalone tasks or schedule exact-time reminders backed by Cloudflare Durable Object alarms.
- One-Tap Actions: Mark tasks complete or snooze reminders right inside Telegram using contextual inline buttons.
- Live Web Search: Pull fresh answers from the web via Tavily whenever needed.
- Persistent Memory: Maintains context across conversations using Cloudflare Workers KV.

## 🏗️ Architecture
```text

Telegram
   │ webhook updates & inline button callbacks
   ▼
Cloudflare Worker ─────► OpenRouter (LLM & tool selection)
   │
   ├── Workers KV ──────────► Conversation history
   └── Durable Object ──────► Tasks, state & scheduled alarms
                                  │
                                  └──► Telegram Bot API (reminder delivery)
Use code with caution.


```


The Worker accepts Telegram updates at `/`. It checks the webhook secret and configured chat ID before passing text to the assistant. The assistant can invoke tools for task management, reminders, web search, and inline buttons.

Tasks and reminders have separate statuses. A task can exist without a reminder. Creating a reminder creates a linked task; completing a task cancels its reminder if it has not fired. A sent reminder does not automatically complete its task.

The Durable Object schedules an alarm for the next due reminder instead of periodically scanning tasks with a cron trigger. Failed Telegram sends are retried with increasing delays. Delivery is best-effort near the due time, not guaranteed to arrive at an exact second.

## Technology

- JavaScript on Cloudflare Workers
- Cloudflare Workers KV
- SQLite-backed Cloudflare Durable Objects and alarms
- Telegram Bot API
- OpenRouter via the OpenAI JavaScript SDK
- Tavily Search API (optional)

## Requirements

- Node.js and npm
- A Cloudflare account with Workers, KV, and Durable Objects enabled
- A Telegram bot created through [BotFather](https://core.telegram.org/bots/features#creating-a-new-bot)
- An [OpenRouter](https://openrouter.ai/) API key
- A [Tavily](https://tavily.com/) API key if you want web search

## Configuration

Configure these values in your local or deployed Worker environment. Do not commit credentials.

| Name | Required | Purpose |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | Yes | Sends replies, reminders, and callback acknowledgements through Telegram. |
| `WEBHOOK_SECRET` | Yes | Must match Telegram's webhook secret token. |
| `MY_CHAT_ID` | Yes | The only chat currently allowed to use the bot. |
| `OPENROUTER_API_KEY` | Yes | Authenticates model requests. |
| `OPENROUTER_MODEL` | No | OpenRouter model ID; defaults to `openai/gpt-4o-mini`. |
| `TAVILY_API_KEY` | No | Enables the `web_search` tool. |

`DOT_MEMORY` and `REMINDER_SCHEDULER` are configured as Cloudflare bindings in [`wrangler.jsonc`](./wrangler.jsonc). The Durable Object SQLite migration is also declared there.

For your own Cloudflare account, create a KV namespace and replace the namespace ID in `wrangler.jsonc`:

```sh
npx wrangler kv namespace create DOT_MEMORY
```

Use the ID returned by Wrangler for the `DOT_MEMORY` binding.

For production, add sensitive values as Worker secrets, for example:

```sh
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put TAVILY_API_KEY
```

Set `MY_CHAT_ID` and, if needed, `OPENROUTER_MODEL` as Worker variables in the Cloudflare dashboard or Wrangler configuration. Use the same `WEBHOOK_SECRET` value when registering the Telegram webhook.

## Run locally

Install dependencies and start Wrangler:

```sh
npm install
npm run dev
```

Provide the required values through your local development environment before sending requests. Wrangler's local configuration options are described in the [Workers development documentation](https://developers.cloudflare.com/workers/development-testing/).

**Local KV caution:** the current Wrangler configuration marks `DOT_MEMORY` as remote. Local development may therefore read and write the configured remote KV namespace. Confirm the binding points to data you are willing to use before testing.

## Deploy and connect Telegram

1. Configure the required production secrets and variables.
2. Deploy the Worker:

   ```sh
   npm run deploy
   ```

3. Register the deployed Worker URL as the Telegram webhook. Replace the placeholders below and use the same secret configured as `WEBHOOK_SECRET`:

   ```sh
   curl --request POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
     --header "Content-Type: application/json" \
     --data '{
       "url": "https://<worker-name>.<account>.workers.dev/",
       "secret_token": "<WEBHOOK_SECRET>",
       "allowed_updates": ["message", "callback_query"]
     }'
   ```

   The `allowed_updates` list is needed for normal messages and inline-button clicks.

The first Durable Object migration is applied through Wrangler's configured migration when you deploy. Existing tasks stored under the previous KV `tasks` key are **not** imported automatically; the new scheduler starts with empty task state and leaves the old KV data untouched.

## Project layout

```text
src/
  agent.js             OpenRouter conversation and tool loop
  index.js             Worker entry point and Telegram webhook handling
  reminder-service.js  Worker-side Durable Object client
  reminders.js         Durable Object task, reminder, callback, and alarm logic
  telegram.js          Telegram Bot API helpers
  tools.js             Assistant tool definitions and execution
wrangler.jsonc         Worker bindings, Durable Object migration, and settings
```
