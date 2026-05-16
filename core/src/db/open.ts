import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { getLoadablePath } from "sqlite-vec";
import { runMigrations } from "./migrations.js";

export interface OpenOptions {
  readonly path: string;
  readonly create?: boolean;
}

export interface CodeIndex {
  readonly db: DatabaseSync;
  close(): void;
}

export function openCodeIndex({ path, create = true }: OpenOptions): CodeIndex {
  if (create) mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path, { allowExtension: true });
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA synchronous = NORMAL");
  db.loadExtension(getLoadablePath());

  runMigrations(db);

  return {
    db,
    close: () => db.close(),
  };
}
