import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { ModelResponse } from "./agent.ts";
import type { Event } from "./store.ts";

function replay(events: Event[]) {
  const messages: ChatCompletionMessageParam[] = [
    {
      role: "developer",
      content: "Email is simulated. Never repeat a send with an unknown outcome.",
    },
  ];
  let callId: string | undefined;
  for (const event of events) {
    switch (event.type) {
      case "RunStarted":
        messages.push({ role: "user", content: event.prompt });
        break;
      case "ToolRequested":
        if (!event.callId) throw new Error("Missing OpenAI tool call ID");
        callId = event.callId;
        messages.push({
          role: "assistant",
          tool_calls: [
            {
              id: callId,
              type: "function",
              function: {
                name: event.name,
                arguments: JSON.stringify(event.name === "sendEmail" ? { body: event.args } : {}),
              },
            },
          ],
        });
        break;
      case "ToolResult":
        if (!callId) throw new Error("Unexpected tool result");
        messages.push({ role: "tool", tool_call_id: callId, content: event.content });
        callId = undefined;
    }
  }
  return messages;
}

export function openAIModel(client = new OpenAI()) {
  return async (events: Event[]): Promise<ModelResponse> => {
    const calls = events.filter((event) => event.type === "ToolRequested").length;
    const result = await client.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-5.4-mini",
      messages: replay(events),
      store: false,
      parallel_tool_calls: false,
      tool_choice: calls >= 5 ? "none" : "auto",
      tools: [
        {
          type: "function",
          function: {
            name: "readFile",
            description: "Read the demo README.md",
            strict: true,
            parameters: {
              type: "object",
              properties: {},
              required: [],
              additionalProperties: false,
            },
          },
        },
        {
          type: "function",
          function: {
            name: "sendEmail",
            description: "Simulate sending an email to the demo recipient",
            strict: true,
            parameters: {
              type: "object",
              properties: { body: { type: "string" } },
              required: ["body"],
              additionalProperties: false,
            },
          },
        },
      ],
    });
    const message = result.choices[0]?.message;
    const call = message?.tool_calls?.[0];
    if (!call) {
      const response = message?.content || message?.refusal;
      if (!response) throw new Error("Empty model response");
      return { type: "RunCompleted", response };
    }
    if (call.type !== "function") throw new Error("Unexpected tool");
    const name = call.function.name;
    if (name !== "sendEmail" && name !== "readFile") throw new Error("Unknown function");
    const args = name === "sendEmail" ? JSON.parse(call.function.arguments).body : "";
    if (typeof args !== "string") throw new Error("Invalid email body");
    return { type: "ToolRequested", callId: call.id, name, args };
  };
}
