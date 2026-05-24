import type { DatabaseSync } from "node:sqlite";
import { DDL_V1, DDL_V2, DDL_V3_ADD_DOC_COMMENT, SCHEMA_VERSION } from "./schema.js";

export class SchemaVersionError extends Error {
  readonly code = "DORA_SCHEMA_VERSION_MISMATCH";
  constructor(
    public readonly onDisk: number,
    public readonly expected: number
  ) {
    super(
      `CodeIndex schema v${onDisk} is newer than this CLI (expects v${expected}); upgrade Dora.`
    );
  }
}

function metaTableExists(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
    .get() as { name?: string } | undefined;
  return !!row?.name;
}

export function readSchemaVersion(db: DatabaseSync): number | null {
  if (!metaTableExists(db)) return null;
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as
    | { value?: string }
    | undefined;
  if (!row?.value) return null;
  const n = Number.parseInt(row.value, 10);
  return Number.isFinite(n) ? n : null;
}

function writeSchemaVersion(db: DatabaseSync, version: number): void {
  db.prepare(
    "INSERT INTO meta(key, value) VALUES ('schema_version', ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value"
  ).run(String(version));
}

export function runMigrations(db: DatabaseSync): void {
  const current = readSchemaVersion(db);

  if (current !== null && current > SCHEMA_VERSION) {
    throw new SchemaVersionError(current, SCHEMA_VERSION);
  }

  db.exec("BEGIN");
  try {
    if (current === null || current < 1) {
      db.exec(DDL_V1);
    }
    if (current === null || current < 2) {
      db.exec(DDL_V2);
    }
    if (current === null || current < 3) {
      // New databases: column is created by DDL_V1's CREATE TABLE since we
      // also include it there going forward. Existing v1/v2 dbs: add via ALTER.
      if (current !== null) {
        try {
          db.exec(DDL_V3_ADD_DOC_COMMENT);
        } catch (err) {
          const msg = (err as Error).message;
          if (!msg.includes("duplicate column")) throw err;
        }
      }
    }
    writeSchemaVersion(db, SCHEMA_VERSION);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
