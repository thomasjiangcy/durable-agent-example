import { DatabaseSync } from "node:sqlite";

export type Input = { id: string; sessionId: string; prompt: string };
export type Event =
  | { type: "RunStarted"; prompt: string }
  | { type: "ToolRequested"; callId?: string; name: "sendEmail" | "readFile"; args: string }
  | { type: "ToolResult"; content: string }
  | { type: "RunCompleted"; response: string };

export function openStore(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS inbox (
      id TEXT UNIQUE NOT NULL, sessionId TEXT NOT NULL, prompt TEXT NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS events (
      runId TEXT NOT NULL REFERENCES inbox(id), event TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox (
      runId TEXT PRIMARY KEY REFERENCES inbox(id), response TEXT NOT NULL,
      delivered INTEGER NOT NULL DEFAULT 0
    );
  `);

  function transaction<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function append(id: string, event: Event) {
    db.prepare("INSERT INTO events VALUES (?, ?)").run(id, JSON.stringify(event));
  }

  function history(id: string): Event[] {
    return db
      .prepare("SELECT event FROM events WHERE runId = ? ORDER BY rowid")
      .all(id)
      .map((row) => JSON.parse(String(row.event)));
  }

  return {
    close: () => db.close(),
    history,
    append,
    enqueue({ id, sessionId, prompt }: Input) {
      return (
        db
          .prepare(`INSERT INTO inbox(id, sessionId, prompt)
        VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING`)
          .run(id, sessionId, prompt).changes === 1
      );
    },
    nextRun() {
      return transaction(() => {
        // A completed run always has an outbox row, even after delivery.
        const item = db
          .prepare(`SELECT id, prompt, consumed FROM inbox
          WHERE NOT EXISTS (SELECT 1 FROM outbox WHERE runId = inbox.id)
          ORDER BY rowid LIMIT 1`)
          .get();
        if (!item) return;
        const id = String(item.id);
        if (!item.consumed) {
          db.prepare("UPDATE inbox SET consumed = 1 WHERE id = ?").run(id);
          append(id, { type: "RunStarted", prompt: String(item.prompt) });
        }
        return id;
      });
    },
    finish(id: string, response: string) {
      transaction(() => {
        append(id, { type: "RunCompleted", response });
        db.prepare("INSERT INTO outbox(runId,response) VALUES (?,?)").run(id, response);
      });
    },
    pendingDelivery() {
      return db
        .prepare(`SELECT runId, sessionId, response FROM outbox
        JOIN inbox ON inbox.id = outbox.runId WHERE delivered = 0
        ORDER BY outbox.rowid LIMIT 1`)
        .get() as { runId: string; sessionId: string; response: string } | undefined;
    },
    delivered(id: string) {
      db.prepare("UPDATE outbox SET delivered = 1 WHERE runId = ?").run(id);
    },
  };
}
export type Store = ReturnType<typeof openStore>;
