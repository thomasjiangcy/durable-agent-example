import type { Event, Store } from "./store.ts";

export type Context = {
  generate?: (messages: Event[]) => Promise<ModelResponse>;
  mailer: { send: (body: string) => Promise<string> };
  workspace: { readFile: () => Promise<string> };
};

const tools = {
  sendEmail: {
    retryable: false,
    execute: (ctx: Context, body: string) => ctx.mailer.send(body),
  },
  readFile: {
    retryable: true,
    execute: (ctx: Context) => ctx.workspace.readFile(),
  },
};

export type ModelResponse = Extract<Event, { type: "ToolRequested" | "RunCompleted" }>;
// A deterministic stand-in for an LLM. One tool call at a time.
function scripted(messages: Event[]): ModelResponse {
  const last = messages.at(-1);
  if (last?.type === "RunStarted") {
    return {
      type: "ToolRequested",
      name: last.prompt.startsWith("email ") ? "sendEmail" : "readFile",
      args: last.prompt.slice(6),
    };
  }
  if (last?.type === "ToolResult") {
    return { type: "RunCompleted", response: last.content };
  }
  throw new Error("Expected a prompt or tool result");
}

export async function runAgent(ctx: Context, id: string, store: Store) {
  const messages = store.history(id);
  const interrupted = messages.at(-1);
  while (true) {
    const last = messages.at(-1);
    if (last?.type === "RunCompleted") return;
    if (last?.type === "ToolRequested") {
      const tool = tools[last.name];
      const content =
        last === interrupted && !tool.retryable
          ? "Email delivery unknown. Check the sent log before retrying."
          : await tool.execute(ctx, last.args);
      const result = { type: "ToolResult", content } as const;
      store.append(id, result);
      messages.push(result);
      continue;
    }
    const response = ctx.generate ? await ctx.generate(messages) : scripted(messages);
    if (response.type === "RunCompleted") {
      store.finish(id, response.response);
      return;
    }
    store.append(id, response);
    messages.push(response);
  }
}
