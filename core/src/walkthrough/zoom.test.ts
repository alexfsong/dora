import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openCodeIndex } from "../db/open.js";
import { zoomIn } from "./zoom.js";
import type { WalkthroughStep } from "./types.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function fresh(): { db: DatabaseSync; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "dora-zoom-"));
  tmpDirs.push(dir);
  const idx = openCodeIndex({ path: join(dir, ".dora", "index.db") });
  return { db: idx.db, close: () => idx.close() };
}

function seedCommunities(db: DatabaseSync): void {
  // Community 1: symbols 1, 2, 3 (file 1). Community 2: symbols 4, 5 (file 2).
  // Edge from 2 (comm 1) → 4 (comm 2). Edge 1→2, 2→3, 4→5.
  // Entry surface of comm 2 = {4} (in-edge from external symbol 2).
  db.prepare(
    `INSERT INTO files (id, path, content_hash, language, byte_size, last_indexed_at)
     VALUES (1, 'src/a.ts', 'h', 'ts', 100, 0), (2, 'src/b.ts', 'h', 'ts', 100, 0)`
  ).run();
  for (const [id, fileId, name, line] of [
    [1, 1, "a1", 1],
    [2, 1, "a2", 10],
    [3, 1, "a3", 20],
    [4, 2, "b1", 1],
    [5, 2, "b2", 10],
  ] as const) {
    db.prepare(
      `INSERT INTO symbols (id, file_id, kind, name, fq_name, start_line, start_col, end_line, end_col, byte_start, byte_end)
       VALUES (?, ?, 'function', ?, ?, ?, 0, ?, 10, 0, 100)`
    ).run(id, fileId, name, name, line, line + 5);
  }
  for (const [id, from, to] of [
    [1, 1, 2],
    [2, 2, 3],
    [3, 2, 4],
    [4, 4, 5],
  ] as const) {
    db.prepare(
      `INSERT INTO edges (id, from_symbol_id, to_symbol_id, kind, resolution,
         site_file_id, site_start_line, site_start_col, site_end_line, site_end_col)
       VALUES (?, ?, ?, 'call', 'static', 1, 1, 0, 1, 10)`
    ).run(id, from, to);
  }
  // pagerank: 5 highest within community 2
  const ranks: ReadonlyArray<[number, number]> = [
    [1, 0.9],
    [2, 0.8],
    [3, 0.7],
    [4, 0.6],
    [5, 0.95],
  ];
  for (const [id, score] of ranks) {
    db.prepare(`INSERT INTO pagerank_scores (symbol_id, score, run_id) VALUES (?, ?, 'r1')`).run(
      id,
      score
    );
  }
  // communities: 1,2,3 → 1 ; 4,5 → 2
  const comm: ReadonlyArray<[number, number]> = [
    [1, 1],
    [2, 1],
    [3, 1],
    [4, 2],
    [5, 2],
  ];
  for (const [id, c] of comm) {
    db.prepare(`INSERT INTO communities (symbol_id, community_id, run_id) VALUES (?, ?, 'r1')`).run(
      id,
      c
    );
  }
}

function makeStep(level: "L1" | "L2" | "L3" | "L4", symbolId: number): WalkthroughStep {
  return {
    id: "x",
    entryPointSymbolId: symbolId,
    symbolId,
    pathSymbolIds: [symbolId],
    depth: 0,
    level,
    span: { filePath: "src/a.ts", startLine: 1, startCol: 0, endLine: 5, endCol: 0 },
    importance: 1,
    pinned: false,
  };
}

describe("zoomIn", () => {
  it("returns already-deepest at L4", () => {
    const { db, close } = fresh();
    try {
      const r = zoomIn(db, makeStep("L4", 1));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.failure.reason).toBe("already-deepest");
    } finally {
      close();
    }
  });

  it("L3 → L4 reroots at same symbol with level L4", () => {
    const { db, close } = fresh();
    try {
      seedCommunities(db);
      const r = zoomIn(db, makeStep("L3", 2));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.child.walkthrough.level).toBe("L4");
        expect(r.child.walkthrough.entryPointSymbolId).toBe(2);
      }
    } finally {
      close();
    }
  });

  it("L2 → L3 picks entry-surface top of community", () => {
    const { db, close } = fresh();
    try {
      seedCommunities(db);
      // Step is at L2, sitting on symbol 5 (community 2). Entry surface = {4}, so child is rooted at 4.
      const r = zoomIn(db, makeStep("L2", 5));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.child.walkthrough.level).toBe("L3");
        expect(r.child.walkthrough.entryPointSymbolId).toBe(4);
      }
    } finally {
      close();
    }
  });

  it("falls back to community top when no external in-edges", () => {
    const { db, close } = fresh();
    try {
      seedCommunities(db);
      // Symbol 1 is in community 1; community 1 has no external in-edges (source community),
      // so entry surface is empty → fall back to community top (highest rank in comm 1 = symbol 1).
      const r = zoomIn(db, makeStep("L1", 1));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.child.walkthrough.level).toBe("L2");
        expect(r.child.walkthrough.entryPointSymbolId).toBe(1);
      }
    } finally {
      close();
    }
  });

  it("fails with no-community when symbol has no community row", () => {
    const { db, close } = fresh();
    try {
      seedCommunities(db);
      // Symbol 999 doesn't exist; getCommunityOf returns null.
      const r = zoomIn(db, makeStep("L2", 999));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.failure.reason).toBe("no-community");
    } finally {
      close();
    }
  });
});
