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
