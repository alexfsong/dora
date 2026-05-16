import type { DatabaseSync } from "node:sqlite";
import type { NodeId } from "./types.js";
import type { EntryPointRecord } from "./entry-points.js";

export function persistPagerank(
  db: DatabaseSync,
  scores: ReadonlyMap<NodeId, number>,
  runId: string
): void {
  const stmt = db.prepare(
    `INSERT INTO pagerank_scores(symbol_id, score, run_id)
     VALUES (?, ?, ?)
     ON CONFLICT(symbol_id) DO UPDATE SET score = excluded.score, run_id = excluded.run_id`
  );
  db.exec("BEGIN");
  try {
    for (const [id, score] of scores) stmt.run(id, score, runId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function persistCommunities(
  db: DatabaseSync,
  communities: ReadonlyMap<NodeId, number>,
  runId: string
): void {
  const stmt = db.prepare(
    `INSERT INTO communities(symbol_id, community_id, run_id)
     VALUES (?, ?, ?)
     ON CONFLICT(symbol_id) DO UPDATE SET community_id = excluded.community_id, run_id = excluded.run_id`
  );
  db.exec("BEGIN");
  try {
    for (const [id, c] of communities) stmt.run(id, c, runId);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function persistEntryPoints(
  db: DatabaseSync,
  eps: ReadonlyArray<EntryPointRecord>,
  runId: string
): void {
  const stmt = db.prepare(
    `INSERT INTO entry_points(symbol_id, kind, source, framework, run_id)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(symbol_id) DO UPDATE SET
       kind = excluded.kind,
       source = excluded.source,
       framework = excluded.framework,
       run_id = excluded.run_id`
  );
  db.exec("BEGIN");
  try {
    for (const ep of eps) {
      stmt.run(ep.symbolId, ep.kind, ep.source, ep.framework ?? null, runId);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
