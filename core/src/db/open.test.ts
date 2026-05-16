import { describe, expect, test, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCodeIndex } from "./open.js";
import { readSchemaVersion, SchemaVersionError, runMigrations } from "./migrations.js";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION } from "./schema.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function tmpIndexPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "dora-test-"));
  tmpDirs.push(dir);
  return join(dir, ".dora", "index.db");
}

describe("openCodeIndex", () => {
  test("creates a fresh index and applies schema v1", () => {
    const path = tmpIndexPath();
    const idx = openCodeIndex({ path });
    try {
      expect(readSchemaVersion(idx.db)).toBe(SCHEMA_VERSION);
      const tables = idx.db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all() as { name: string }[];
      const names = tables.map((t) => t.name);
      expect(names).toEqual(
        expect.arrayContaining([
          "meta",
          "files",
          "symbols",
          "edges",
          "ingestion_reports",
          "embedding_index",
        ])
      );
    } finally {
      idx.close();
    }
  });

  test("reopen is idempotent", () => {
    const path = tmpIndexPath();
    openCodeIndex({ path }).close();
    const idx = openCodeIndex({ path });
    try {
      expect(readSchemaVersion(idx.db)).toBe(SCHEMA_VERSION);
    } finally {
      idx.close();
    }
  });

  test("refuses to open an index newer than the CLI", () => {
    const path = tmpIndexPath();
    const idx = openCodeIndex({ path });
    idx.db
      .prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'")
      .run(String(SCHEMA_VERSION + 1));
    idx.close();

    expect(() => openCodeIndex({ path })).toThrowError(SchemaVersionError);
  });

  test("runMigrations on an empty db creates the schema and stamps version", () => {
    const db = new DatabaseSync(":memory:");
    runMigrations(db);
    expect(readSchemaVersion(db)).toBe(SCHEMA_VERSION);
    db.close();
  });
});
