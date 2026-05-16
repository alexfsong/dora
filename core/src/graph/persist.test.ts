import { describe, expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCodeIndex } from "../db/open.js";
import { persistPagerank, persistCommunities, persistEntryPoints } from "./persist.js";
import {
  getTopByPagerank,
  getPagerank,
  getCommunityMembers,
  getCommunityOf,
  getEntryPoints,
  getNeighbors,
} from "./query.js";

function freshIndex(): ReturnType<typeof openCodeIndex> {
  const dir = mkdtempSync(join(tmpdir(), "dora-graph-"));
  return openCodeIndex({ path: join(dir, "index.db") });
}

function seedSymbols(db: import("node:sqlite").DatabaseSync, n: number): number[] {
  db.exec("BEGIN");
  const fileStmt = db.prepare(
    `INSERT INTO files(path, content_hash, language, byte_size, last_indexed_at)
     VALUES (?, ?, ?, ?, ?)`
  );
  const fileRes = fileStmt.run("a.ts", "h", "typescript", 0, 0);
  const fileId = Number(fileRes.lastInsertRowid);
  const symStmt = db.prepare(
    `INSERT INTO symbols(file_id, kind, name, fq_name, start_line, start_col, end_line, end_col, byte_start, byte_end)
     VALUES (?, 'function', ?, ?, 1, 1, 1, 1, 0, 0)`
  );
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = symStmt.run(fileId, `f${i}`, `mod.f${i}`);
    ids.push(Number(r.lastInsertRowid));
  }
  db.exec("COMMIT");
  return ids;
}

function seedEdge(
  db: import("node:sqlite").DatabaseSync,
  from: number,
  to: number,
  kind = "call"
): void {
  const fileRow = db.prepare("SELECT id FROM files LIMIT 1").get() as { id: number };
  db.prepare(
    `INSERT INTO edges(from_symbol_id, to_symbol_id, kind, resolution, site_file_id,
       site_start_line, site_start_col, site_end_line, site_end_col)
     VALUES (?, ?, ?, 'static', ?, 1, 1, 1, 1)`
  ).run(from, to, kind, fileRow.id);
}

describe("graph persistence", () => {
  test("pagerank round-trip + top-k order", () => {
    const idx = freshIndex();
    try {
      const ids = seedSymbols(idx.db, 3);
      const scores = new Map([
        [ids[0]!, 0.2],
        [ids[1]!, 0.5],
        [ids[2]!, 0.3],
      ]);
      persistPagerank(idx.db, scores, "run-1");
      const top = getTopByPagerank(idx.db, 2);
      expect(top[0]!.symbolId).toBe(ids[1]);
      expect(top[1]!.symbolId).toBe(ids[2]);
      expect(getPagerank(idx.db, ids[0]!)).toBeCloseTo(0.2);
      expect(getPagerank(idx.db, 9999)).toBeNull();
    } finally {
      idx.close();
    }
  });

  test("communities round-trip", () => {
    const idx = freshIndex();
    try {
      const ids = seedSymbols(idx.db, 4);
      const c = new Map([
        [ids[0]!, 0],
        [ids[1]!, 0],
        [ids[2]!, 1],
        [ids[3]!, 1],
      ]);
      persistCommunities(idx.db, c, "run-1");
      expect(getCommunityMembers(idx.db, 0).sort()).toEqual([ids[0], ids[1]].sort());
      expect(getCommunityMembers(idx.db, 1).sort()).toEqual([ids[2], ids[3]].sort());
      expect(getCommunityOf(idx.db, ids[0]!)).toBe(0);
      expect(getCommunityOf(idx.db, 9999)).toBeNull();
    } finally {
      idx.close();
    }
  });

  test("entry points round-trip with optional framework", () => {
    const idx = freshIndex();
    try {
      const ids = seedSymbols(idx.db, 2);
      persistEntryPoints(
        idx.db,
        [
          { symbolId: ids[0]!, kind: "python-main", source: "static" },
          { symbolId: ids[1]!, kind: "flask-route", source: "static", framework: "flask" },
        ],
        "run-1"
      );
      const eps = getEntryPoints(idx.db);
      expect(eps).toHaveLength(2);
      const flask = eps.find((e) => e.kind === "flask-route")!;
      expect(flask.framework).toBe("flask");
      const main = eps.find((e) => e.kind === "python-main")!;
      expect(main.framework).toBeUndefined();
    } finally {
      idx.close();
    }
  });

  test("upsert overwrites prior score for same symbol", () => {
    const idx = freshIndex();
    try {
      const ids = seedSymbols(idx.db, 1);
      persistPagerank(idx.db, new Map([[ids[0]!, 0.1]]), "run-1");
      persistPagerank(idx.db, new Map([[ids[0]!, 0.9]]), "run-2");
      expect(getPagerank(idx.db, ids[0]!)).toBeCloseTo(0.9);
    } finally {
      idx.close();
    }
  });

  test("getNeighbors reads from edges table", () => {
    const idx = freshIndex();
    try {
      const ids = seedSymbols(idx.db, 3);
      seedEdge(idx.db, ids[0]!, ids[1]!, "call");
      seedEdge(idx.db, ids[2]!, ids[1]!, "call");
      const outs = getNeighbors(idx.db, ids[0]!, "out");
      expect(outs).toHaveLength(1);
      expect(outs[0]!.symbolId).toBe(ids[1]);
      const ins = getNeighbors(idx.db, ids[1]!, "in");
      expect(ins.map((r) => r.symbolId).sort()).toEqual([ids[0], ids[2]].sort());
      const both = getNeighbors(idx.db, ids[1]!, "both");
      expect(both).toHaveLength(2);
    } finally {
      idx.close();
    }
  });
});
