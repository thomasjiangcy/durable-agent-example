import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { mkdirSync } from "node:fs";
import { appendFile, readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { runAgent, type Context } from "./agent.ts";
import { openStore } from "./store.ts";

mkdirSync("data", { recursive: true });
const store = openStore("data/agent.sqlite");
const ctx: Context = {
  mailer: {
    async send(body) {
      await appendFile("data/sent.jsonl", JSON.stringify({ body }) + "\n");
      console.log("Simulated email sent. Waiting 5s before recording the result.");
      await sleep(5000);
      return "Email sent.";
    },
  },
  workspace: { readFile: () => readFile("README.md", "utf8") },
};

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

const app = new Hono();
app.post("/events", async (c) => {
  const data = await c.req.json<Record<string, unknown>>().catch(() => null);
  const { id, sessionId, prompt } = data ?? {};
  if (!nonempty(id) || !nonempty(sessionId) || !nonempty(prompt)) {
    return c.text("Expected id, sessionId and prompt", 400);
  }
  const accepted = store.enqueue({ id, sessionId, prompt });
  return c.json({ accepted }, 202);
});
app.get("/events/:id", (c) => c.json(store.history(c.req.param("id"))));

// One local worker serializes runs and polls SQLite, including after a restart.
async function work() {
  while (true) {
    const item = store.pendingDelivery();
    if (item) {
      console.log("Reply:", item);
      store.delivered(item.runId);
      continue;
    }
    const id = store.nextRun();
    if (id) await runAgent(ctx, id, store);
    else await sleep(250);
  }
}

serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 3000 }, () => {
  console.log("Listening at http://127.0.0.1:3000");
  void work();
});
