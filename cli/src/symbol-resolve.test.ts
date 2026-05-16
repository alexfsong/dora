import { afterEach, describe, it, expect } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCodeIndex } from "@dora/core";
import { resolveSymbol, SymbolNotFoundError } from "./symbol-resolve.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function makeIndex(): ReturnType<typeof openCodeIndex> {
  const d = mkdtempSync(join(tmpdir(), "dora-cli-sym-"));
  dirs.push(d);
  const idx = openCodeIndex({ path: join(d, ".dora", "index.db") });
  idx.db.exec(
    `INSERT INTO files (id, path, content_hash, language, byte_size, last_indexed_at)
       VALUES (1, 'src/a.ts', 'h', 'ts', 100, 1);
     INSERT INTO symbols (id, file_id, kind, name, fq_name, start_line, start_col, end_line, end_col, byte_start, byte_end)
       VALUES (1, 1, 'function', 'foo', 'mod.foo', 10, 0, 12, 0, 0, 30),
              (2, 1, 'function', 'bar', 'mod.bar', 20, 0, 22, 0, 50, 80),
              (3, 1, 'function', 'foo', 'other.foo', 30, 0, 32, 0, 90, 120);`
  );
  return idx;
}

describe("resolveSymbol", () => {
  it("resolves by numeric id", () => {
    const idx = makeIndex();
    try {
      expect(resolveSymbol(idx.db, "2")).toMatchObject({ id: 2, name: "bar" });
    } finally {
      idx.close();
    }
  });

  it("resolves a unique fq_name", () => {
    const idx = makeIndex();
    try {
      expect(resolveSymbol(idx.db, "mod.bar")).toMatchObject({ id: 2 });
    } finally {
      idx.close();
    }
  });

  it("throws ambiguity for shared short name", () => {
    const idx = makeIndex();
    try {
      expect(() => resolveSymbol(idx.db, "foo")).toThrow(SymbolNotFoundError);
    } finally {
      idx.close();
    }
  });

  it("throws not-found with no candidates", () => {
    const idx = makeIndex();
    try {
      try {
        resolveSymbol(idx.db, "absent");
        throw new Error("expected throw");
      } catch (err) {
        expect(err).toBeInstanceOf(SymbolNotFoundError);
        expect((err as SymbolNotFoundError).candidates).toHaveLength(0);
      }
    } finally {
      idx.close();
    }
  });
});
