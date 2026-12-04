import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Database, Statement } from "../environment";

type Value = string | number | null;

export function openLocalDatabase(path: string, migrations: string) {
  const sql = new DatabaseSync(path);
  sql.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000");
  sql.exec(`CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS local_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);

  function transaction<T>(work: () => T) {
    sql.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      sql.exec("COMMIT");
      return result;
    } catch (error) {
      sql.exec("ROLLBACK");
      throw error;
    }
  }

  for (const file of readdirSync(migrations).filter((name) => /^\d+_.+\.sql$/.test(name)).sort()) {
    transaction(() => {
      if (sql.prepare("SELECT name FROM local_migrations WHERE name = ?").get(file)) return;
      sql.exec(readFileSync(join(migrations, file), "utf8"));
      sql.prepare("INSERT INTO local_migrations VALUES (?)").run(file);
    });
  }

  const changes = sql.prepare("SELECT total_changes() AS total, changes() AS last");
  const statements = new WeakMap<Statement, () => { results: unknown[]; meta: { changes: number } }>();
  const db: Database = {
    prepare(query) {
      function bind(...parameters: Value[]): Statement {
        const evaluate = () => {
          const before = changes.get()!.total;
          const results = sql.prepare(query).all(...parameters);
          const after = changes.get()!;
          return { results, meta: { changes: before === after.total ? 0 : Number(after.last) } };
        };
        const statement: Statement = {
          bind,
          async first<T>() { return (sql.prepare(query).get(...parameters) ?? null) as T | null; },
          async all<T>() { const result = evaluate(); return { ...result, results: result.results as T[] }; },
          async run() { return evaluate(); },
        };
        statements.set(statement, evaluate);
        return statement;
      }
      return bind();
    },
    async batch(entries) { return transaction(() => entries.map((entry) => statements.get(entry)!())); },
  };

  function get(key: string) {
    return sql.prepare("SELECT value FROM local_settings WHERE key = ?").get(key)?.value as string | undefined;
  }

  function set(key: string, value: string) {
    sql.prepare("INSERT INTO local_settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  return { sql, db, transaction, get, set };
}

export type LocalDatabase = ReturnType<typeof openLocalDatabase>;
