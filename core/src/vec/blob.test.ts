import { describe, expect, test, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCodeIndex } from "../db/open.js";
import { ensureVecTable, f32Blob, blobToF32 } from "./blob.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function tmpIndexPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "dora-vec-test-"));
  tmpDirs.push(dir);
  return join(dir, ".dora", "index.db");
}

describe("sqlite-vec integration", () => {
  test("kNN roundtrip via vec0 virtual table", () => {
    const idx = openCodeIndex({ path: tmpIndexPath() });
    try {
      ensureVecTable(idx.db, "vec_symbols", 4);
      const insert = idx.db.prepare("INSERT INTO vec_symbols(rowid, embedding) VALUES (?, ?)");
      insert.run(BigInt(1), f32Blob([1, 0, 0, 0]));
      insert.run(BigInt(2), f32Blob([0, 1, 0, 0]));
      insert.run(BigInt(3), f32Blob([0.9, 0.1, 0, 0]));

      const rows = idx.db
        .prepare(
          "SELECT rowid, vec_distance_L2(embedding, ?) AS d FROM vec_symbols ORDER BY d LIMIT 2"
        )
        .all(f32Blob([1, 0, 0, 0])) as { rowid: number; d: number }[];
      expect(rows[0]!.rowid).toBe(1);
      expect(rows[1]!.rowid).toBe(3);
    } finally {
      idx.close();
    }
  });

  test("blobToF32 inverts f32Blob", () => {
    const v = [0.5, -1.25, 1024, -1e-7];
    const decoded = Array.from(blobToF32(f32Blob(v)));
    for (let i = 0; i < v.length; i++) {
      expect(decoded[i]).toBeCloseTo(v[i]!, 5);
    }
  });
});
