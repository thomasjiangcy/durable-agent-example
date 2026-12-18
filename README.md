# durable-agent-example

Companion code for _Building a durable and event-driven agent_. This local demo uses SQLite, a scripted model and simulated email. No API keys required.

## Setup

With [mise](https://mise.jdx.dev/) activated in your shell, run the following from the repo root.

```sh
mise trust
mise install
pnpm install
pnpm dev
```

In a second terminal, send an event.

```sh
curl http://127.0.0.1:3000/events -H 'Content-Type: application/json' \
  -d '{"id":"evt-1","sessionId":"demo","prompt":"email Hello!"}'
```

Press Ctrl+C during the five-second pause, then restart with `pnpm dev`. Check `curl http://127.0.0.1:3000/events/evt-1` for the recovered run and `data/sent.jsonl` for the single simulated email. Use a fresh event ID to run it again.

Run `pnpm check` for formatting, linting, type checks and tests.

## Try OpenAI

Stop the demo, set `OPENAI_API_KEY` in your shell or a local `.env` file, then run `pnpm dev:openai`. This uses `gpt-5.4-mini` by default (override with `OPENAI_MODEL`). Prompts and tool results go to OpenAI and API charges apply. Email stays simulated.

```sh
curl http://127.0.0.1:3000/events -H 'Content-Type: application/json' \
  -d '{"id":"live-1","sessionId":"demo","prompt":"Read the README and explain how to test crash recovery."}'
```

Watch the server terminal for the reply. Restart with the same command to resume. The two modes use separate SQLite databases.
