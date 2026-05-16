import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCodeIndex } from "@dora/core";
import { ingestRepo } from "./ingest.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), "dora-ing-"));
  dirs.push(d);
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(d, rel);
    mkdirSync(join(abs, ".."), { recursive: true });
    writeFileSync(abs, content);
  }
  return d;
}

describe("ingestRepo", () => {
  it("indexes a tiny TS repo and detects intra-file call edges", async () => {
    const root = repo({
      "src/a.ts": `export function foo() { return 1; }\nexport function bar() { return foo(); }\n`,
      "README.md": "ignored\n",
    });
    const idx = openCodeIndex({ path: join(root, ".dora", "index.db") });
    try {
      const report = await ingestRepo({ root, db: idx.db });
      expect(report.fileCount).toBe(1);
      expect(report.symbolCount).toBeGreaterThanOrEqual(2);
      const edges = idx.db
        .prepare(`SELECT from_symbol_id, to_symbol_id, kind, resolution FROM edges`)
        .all() as unknown as Array<{
        from_symbol_id: number;
        to_symbol_id: number;
        kind: string;
        resolution: string;
      }>;
      expect(edges.length).toBeGreaterThan(0);
      expect(edges[0]?.kind).toBe("call");
      expect(edges[0]?.resolution).toBe("inferred");

      const pr = idx.db
        .prepare(`SELECT COUNT(*) AS n FROM pagerank_scores`)
        .get() as unknown as { n: number };
      expect(pr.n).toBeGreaterThan(0);
    } finally {
      idx.close();
    }
  });

  it("emits an ingestion report row for unparsable files", async () => {
    const root = repo({
      "src/broken.py": `def foo(:\n`,
      "src/ok.py": `def bar():\n    return 1\n`,
    });
    const idx = openCodeIndex({ path: join(root, ".dora", "index.db") });
    try {
      await ingestRepo({ root, db: idx.db });
      const errors = idx.db
        .prepare(`SELECT level, category FROM ingestion_reports WHERE level = 'warn'`)
        .all() as unknown as Array<{ level: string; category: string }>;
      const hasParseErr = errors.some((r) => r.category === "parse-error");
      expect(hasParseErr).toBe(true);
    } finally {
      idx.close();
    }
  });
});
