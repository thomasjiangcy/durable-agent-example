import OpenAI from "openai";
import { expect, it, vi } from "vitest";
import { runAgent } from "../src/agent.ts";
import { openAIModel } from "../src/openai.ts";
import { openStore } from "../src/store.ts";

it("replays the original OpenAI tool call ID after a restart", async () => {
  const store = openStore();
  store.enqueue({ id: "1", sessionId: "demo", prompt: "Read the README" });
  store.nextRun();
  const call = {
    id: "call_123",
    type: "function",
    function: { name: "readFile", arguments: "{}" },
  };
  const requests: unknown[] = [];
  const client = new OpenAI({
    apiKey: "test",
    maxRetries: 0,
    fetch: async (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      if (requests.length === 2)
        return Response.json({ error: { message: "offline" } }, { status: 503 });
      const message = requests.length === 1 ? { tool_calls: [call] } : { content: "Done" };
      return Response.json({ choices: [{ message }] });
    },
  });
  const ctx = {
    generate: openAIModel(client),
    workspace: { readFile: vi.fn(async () => "README text") },
    mailer: { send: vi.fn(async () => "Sent") },
  };
  await expect(runAgent(ctx, "1", store)).rejects.toThrow();
  await runAgent(ctx, "1", store);
  expect(ctx.workspace.readFile).toHaveBeenCalledTimes(1);
  expect(requests[2]).toMatchObject({
    parallel_tool_calls: false,
    messages: [
      { role: "developer" },
      { role: "user", content: "Read the README" },
      { role: "assistant", tool_calls: [call] },
      { role: "tool", tool_call_id: "call_123", content: "README text" },
    ],
  });
  expect(store.pendingDelivery()?.response).toBe("Done");
  store.close();
});
