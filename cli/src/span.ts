import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { SpanInput, NeighborRef } from "@dora/llm";

function readSpanText(absPath: string, startLine: number, endLine: number): string {
  const raw = readFileSync(absPath, "utf8");
  const lines = raw.split(/\r?\n/);
  return lines.slice(startLine - 1, endLine).join("\n");
}

export function loadSpan(
  db: DatabaseSync,
  symbolId: number,
  repoRoot: string
): SpanInput | undefined {
  const row = db
    .prepare(
      `SELECT f.path, s.start_line, s.end_line
         FROM symbols s JOIN files f ON f.id = s.file_id
         WHERE s.id = ?`
    )
    .get(symbolId) as unknown as
      | { path: string; start_line: number; end_line: number }
      | undefined;
  if (!row) return undefined;
  const abs = resolve(repoRoot, row.path);
  return {
    filePath: row.path,
    startLine: row.start_line,
    endLine: row.end_line,
    text: readSpanText(abs, row.start_line, row.end_line),
  };
}

interface NeighborRow {
  path: string;
  start_line: number;
  name: string;
  fq_name: string;
}

export function loadNeighbors(
  db: DatabaseSync,
  symbolId: number
): { callers: NeighborRef[]; callees: NeighborRef[] } {
  const callers = db
    .prepare(
      `SELECT DISTINCT f.path AS path, s.start_line AS start_line, s.name AS name, s.fq_name AS fq_name
         FROM edges e
         JOIN symbols s ON s.id = e.from_symbol_id
         JOIN files f ON f.id = s.file_id
        WHERE e.to_symbol_id = ? AND e.kind = 'call'
        ORDER BY s.id LIMIT 10`
    )
    .all(symbolId) as unknown as NeighborRow[];
  const callees = db
    .prepare(
      `SELECT DISTINCT f.path AS path, s.start_line AS start_line, s.name AS name, s.fq_name AS fq_name
         FROM edges e
         JOIN symbols s ON s.id = e.to_symbol_id
         JOIN files f ON f.id = s.file_id
        WHERE e.from_symbol_id = ? AND e.kind = 'call'
        ORDER BY s.id LIMIT 10`
    )
    .all(symbolId) as unknown as NeighborRow[];
  const toRef = (r: NeighborRow): NeighborRef => ({
    filePath: r.path,
    line: r.start_line,
    name: r.fq_name || r.name,
  });
  return { callers: callers.map(toRef), callees: callees.map(toRef) };
}
