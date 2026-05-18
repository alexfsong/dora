import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openCodeIndex } from "../db/open.js";
import { generateAllEntryPoints, generateWalkthrough } from "./generate.js";
import { generateAdapterWalkthrough } from "./adapter.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function freshIndex(): { db: DatabaseSync; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "dora-wt-"));
  tmpDirs.push(dir);
  const idx = openCodeIndex({ path: join(dir, ".dora", "index.db") });
  return { db: idx.db, close: () => idx.close() };
}

function insertFile(db: DatabaseSync, id: number, path: string): void {
  db.prepare(
    `INSERT INTO files (id, path, content_hash, language, byte_size, last_indexed_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, path, "h", "ts", 100, 0);
}

function insertSymbol(
  db: DatabaseSync,
  id: number,
  fileId: number,
  name: string,
  line: number
): void {
  db.prepare(
    `INSERT INTO symbols (id, file_id, kind, name, fq_name, start_line, start_col, end_line, end_col, byte_start, byte_end)
     VALUES (?, ?, 'function', ?, ?, ?, 0, ?, 10, 0, 100)`
  ).run(id, fileId, name, name, line, line + 5);
}

function insertEdge(
  db: DatabaseSync,
  id: number,
  from: number,
  to: number,
  kind: string,
  resolution: string,
  siteFileId: number,
  candidates: ReadonlyArray<number> | null = null
): void {
  db.prepare(
    `INSERT INTO edges (id, from_symbol_id, to_symbol_id, kind, resolution,
       site_file_id, site_start_line, site_start_col, site_end_line, site_end_col, candidate_targets)
     VALUES (?, ?, ?, ?, ?, ?, 1, 0, 1, 10, ?)`
  ).run(id, from, to, kind, resolution, siteFileId, candidates ? JSON.stringify(candidates) : null);
}

function insertPagerank(db: DatabaseSync, symbolId: number, score: number): void {
  db.prepare(`INSERT INTO pagerank_scores (symbol_id, score, run_id) VALUES (?, ?, 'r1')`).run(
    symbolId,
    score
  );
}

function insertEntryPoint(
  db: DatabaseSync,
  symbolId: number,
  framework: string | null = null
): void {
  db.prepare(
    `INSERT INTO entry_points (symbol_id, kind, source, framework, run_id) VALUES (?, 'main', 'heuristic', ?, 'r1')`
  ).run(symbolId, framework);
}

function seed(db: DatabaseSync): void {
  insertFile(db, 1, "src/a.ts");
  insertFile(db, 2, "src/b.ts");
  insertSymbol(db, 1, 1, "entry", 10);
  insertSymbol(db, 2, 1, "helper", 30);
  insertSymbol(db, 3, 2, "deep", 5);
  insertEdge(db, 1, 1, 2, "call", "static", 1);
  insertEdge(db, 2, 2, 3, "call", "inferred", 1, [3, 7]);
  insertPagerank(db, 1, 1.0);
  insertPagerank(db, 2, 0.5);
  insertPagerank(db, 3, 0.4);
}

describe("generateWalkthrough (sqlite)", () => {
  it("walks call graph and surfaces edge resolution from DB", () => {
    const { db, close } = freshIndex();
    try {
      seed(db);
      const { walkthrough } = generateWalkthrough(db, 1);
      expect(walkthrough.steps.map((s) => s.symbolId)).toEqual([1, 2, 3]);
      expect(walkthrough.steps[2]?.edge?.resolution).toBe("inferred");
      expect(walkthrough.steps[2]?.edge?.candidateTargets).toEqual([3, 7]);
      expect(walkthrough.steps[0]?.span.filePath).toBe("src/a.ts");
      expect(walkthrough.steps[2]?.span.filePath).toBe("src/b.ts");
    } finally {
      close();
    }
  });

  it("respects per-request knob override", () => {
    const { db, close } = freshIndex();
    try {
      seed(db);
      const { walkthrough } = generateWalkthrough(db, 1, { knobs: { maxDepth: 1 } });
      expect(walkthrough.steps.map((s) => s.symbolId)).toEqual([1, 2]);
      expect(walkthrough.knobs.maxDepth).toBe(1);
    } finally {
      close();
    }
  });

  it("reports unreachable pins", () => {
    const { db, close } = freshIndex();
    try {
      seed(db);
      insertFile(db, 3, "src/c.ts");
      insertSymbol(db, 99, 3, "orphan", 1);
      const { unreachablePins } = generateWalkthrough(db, 1, { knobs: { pins: [99] } });
      expect(unreachablePins).toEqual([99]);
    } finally {
      close();
    }
  });

  it("generateAllEntryPoints emits one walkthrough per entry", () => {
    const { db, close } = freshIndex();
    try {
      seed(db);
      insertEntryPoint(db, 1);
      insertEntryPoint(db, 2);
      const all = generateAllEntryPoints(db);
      expect(all.map((x) => x.entry.symbolId).sort()).toEqual([1, 2]);
      for (const w of all) {
        expect(w.result.walkthrough.steps[0]?.symbolId).toBe(w.entry.symbolId);
      }
    } finally {
      close();
    }
  });
});

describe("generateAdapterWalkthrough", () => {
  it("emits virtual root with sorted+paged children", () => {
    const { db, close } = freshIndex();
    try {
      // entries 10..15, ranks descending so order is deterministic
      for (let i = 10; i <= 15; i++) {
        insertFile(db, i, `src/route${i}.ts`);
        insertSymbol(db, i, i, `route${i}`, 1);
        insertPagerank(db, i, 1 - (i - 10) * 0.1);
      }
      // adapter symbol itself
      insertFile(db, 100, "src/app.ts");
      insertSymbol(db, 100, 100, "app", 1);

      const result = generateAdapterWalkthrough(
        db,
        { framework: "flask", adapterSymbolId: 100, children: [12, 10, 14, 11, 13, 15] },
        { pageSize: 3 }
      );
      expect(result.root.id).toBe("adapter:flask:100");
      expect(result.root.framework).toBe("flask");
      // Sorted by pagerank desc, so 10 (rank 1.0), 11, 12 first page
      expect(result.walkthroughs.map((w) => w.entry.symbolId)).toEqual([10, 11, 12]);
      expect(result.page.nextPageToken).toBe("3");
      expect(result.root.children).toHaveLength(6);
    } finally {
      close();
    }
  });

  it("paginates with pageToken", () => {
    const { db, close } = freshIndex();
    try {
      for (let i = 10; i <= 12; i++) {
        insertFile(db, i, `src/r${i}.ts`);
        insertSymbol(db, i, i, `r${i}`, 1);
        insertPagerank(db, i, 1 - (i - 10) * 0.1);
      }
      insertFile(db, 100, "src/app.ts");
      insertSymbol(db, 100, 100, "app", 1);

      const page1 = generateAdapterWalkthrough(
        db,
        { framework: "flask", adapterSymbolId: 100, children: [10, 11, 12] },
        { pageSize: 2 }
      );
      expect(page1.walkthroughs.map((w) => w.entry.symbolId)).toEqual([10, 11]);
      expect(page1.page.nextPageToken).toBe("2");

      const page2 = generateAdapterWalkthrough(
        db,
        { framework: "flask", adapterSymbolId: 100, children: [10, 11, 12] },
        { pageSize: 2, pageToken: "2" }
      );
      expect(page2.walkthroughs.map((w) => w.entry.symbolId)).toEqual([12]);
      expect(page2.page.nextPageToken).toBeNull();
    } finally {
      close();
    }
  });
});
