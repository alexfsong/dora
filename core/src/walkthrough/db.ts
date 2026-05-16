import type { DatabaseSync } from "node:sqlite";
import type { NodeId } from "../graph/types.js";
import type { EdgeResolution, SpanRef } from "./types.js";

interface SymbolSpanRow {
  path: string;
  start_line: number;
  start_col: number;
  end_line: number;
  end_col: number;
}

export function makeSpanLookup(db: DatabaseSync): (id: NodeId) => SpanRef | undefined {
  const stmt = db.prepare(
    `SELECT f.path AS path, s.start_line AS start_line, s.start_col AS start_col,
            s.end_line AS end_line, s.end_col AS end_col
       FROM symbols s
       JOIN files f ON f.id = s.file_id
      WHERE s.id = ?`
  );
  return (id) => {
    const row = stmt.get(id) as SymbolSpanRow | undefined;
    if (!row) return undefined;
    return {
      filePath: row.path,
      startLine: row.start_line,
      startCol: row.start_col,
      endLine: row.end_line,
      endCol: row.end_col,
    };
  };
}

interface EdgeRow {
  resolution: string;
  candidate_targets: string | null;
  site_file_path: string | null;
  site_start_line: number;
  site_start_col: number;
  site_end_line: number;
  site_end_col: number;
}

export interface EdgeMetaResult {
  readonly resolution: EdgeResolution;
  readonly candidateTargets?: ReadonlyArray<NodeId>;
  readonly site?: SpanRef;
}

export function makeEdgeMetaLookup(
  db: DatabaseSync
): (from: NodeId, to: NodeId, kind: string) => EdgeMetaResult | undefined {
  const stmt = db.prepare(
    `SELECT e.resolution AS resolution, e.candidate_targets AS candidate_targets,
            f.path AS site_file_path,
            e.site_start_line AS site_start_line, e.site_start_col AS site_start_col,
            e.site_end_line   AS site_end_line,   e.site_end_col   AS site_end_col
       FROM edges e
       JOIN files f ON f.id = e.site_file_id
      WHERE e.from_symbol_id = ? AND e.to_symbol_id = ? AND e.kind = ?
      LIMIT 1`
  );
  return (from, to, kind) => {
    const row = stmt.get(from, to, kind) as EdgeRow | undefined;
    if (!row) return undefined;
    const resolution: EdgeResolution = row.resolution === "inferred" ? "inferred" : "static";
    const candidateTargets =
      row.candidate_targets !== null
        ? (JSON.parse(row.candidate_targets) as ReadonlyArray<NodeId>)
        : undefined;
    const site: SpanRef | undefined =
      row.site_file_path !== null
        ? {
            filePath: row.site_file_path,
            startLine: row.site_start_line,
            startCol: row.site_start_col,
            endLine: row.site_end_line,
            endCol: row.site_end_col,
          }
        : undefined;
    return {
      resolution,
      ...(candidateTargets ? { candidateTargets } : {}),
      ...(site ? { site } : {}),
    };
  };
}

export function makeImportanceLookup(db: DatabaseSync): (id: NodeId) => number {
  const stmt = db.prepare(`SELECT score FROM pagerank_scores WHERE symbol_id = ?`);
  return (id) => {
    const row = stmt.get(id) as { score: number } | undefined;
    return row?.score ?? 0;
  };
}
