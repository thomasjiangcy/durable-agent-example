import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { runAgent } from "../src/agent.ts";
import { openStore } from "../src/store.ts";

const input = { id: "evt-1", sessionId: "demo", prompt: "email Hello!" };
function context() {
  return {
    mailer: { send: vi.fn(async () => "Sent") },
    workspace: { readFile: vi.fn(async () => "README") },
  };
}

it("deduplicates events and processes the oldest unfinished run first", async () => {
  const store = openStore();
  expect(store.enqueue(input)).toBe(true);
  expect(store.enqueue(input)).toBe(false);
  store.enqueue({ ...input, id: "evt-2" });
  expect(store.nextRun()).toBe(input.id);
  const ctx = context();
  await runAgent(ctx, input.id, store);
  expect(ctx.mailer.send).toHaveBeenCalledWith("Hello!");
  expect(store.nextRun()).toBe("evt-2");
  expect(store.enqueue(input)).toBe(false);
  store.close();
});

it("resumes after consumption and recovers pending delivery across restarts", async ({
  onTestFinished,
}) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-"));
  const path = join(dir, "db");
  let store = openStore(path);
  onTestFinished(() => {
    store.close();
    rmSync(dir, { recursive: true });
  });
  store.enqueue(input);
  store.nextRun();
  store.close();
  store = openStore(path);
  expect(store.nextRun()).toBe(input.id);
  expect(store.history(input.id)).toHaveLength(1);
  await runAgent(context(), input.id, store);
  store.close();
  store = openStore(path);
  expect(store.nextRun()).toBeUndefined();
  expect(store.pendingDelivery()).toEqual({ sessionId: "demo", runId: input.id, response: "Sent" });
  store.delivered(input.id);
  expect(store.pendingDelivery()).toBeUndefined();
});

it("records uncertainty when a send may already have succeeded", async () => {
  const store = openStore();
  store.enqueue(input);
  store.nextRun();
  const ctx = context();
  ctx.mailer.send.mockRejectedValueOnce(new Error("lost result"));
  await expect(runAgent(ctx, input.id, store)).rejects.toThrow("lost result");
  await runAgent(ctx, input.id, store);
  expect(ctx.mailer.send).toHaveBeenCalledTimes(1);
  expect(store.pendingDelivery()?.response).toContain("unknown");
  store.close();
});

it("retries an interrupted read", async () => {
  const store = openStore();
  store.enqueue({ ...input, prompt: "read" });
  store.nextRun();
  const ctx = context();
  ctx.workspace.readFile.mockRejectedValueOnce(new Error("interrupted"));
  await expect(runAgent(ctx, input.id, store)).rejects.toThrow("interrupted");
  await runAgent(ctx, input.id, store);
  expect(ctx.workspace.readFile).toHaveBeenCalledTimes(2);
  expect(store.pendingDelivery()?.response).toBe("README");
  store.close();
});

it("rolls back the completion event if outbox insertion fails", () => {
  const store = openStore();
  store.enqueue(input);
  store.nextRun();
  store.finish(input.id, "first");
  expect(() => store.finish(input.id, "duplicate")).toThrow();
  expect(store.history(input.id)).toHaveLength(2);
  store.close();
});
