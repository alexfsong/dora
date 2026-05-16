import type { DatabaseSync } from "node:sqlite";

export interface ResolvedSymbol {
  readonly id: number;
  readonly fqName: string;
  readonly name: string;
  readonly path: string;
  readonly startLine: number;
}

export class SymbolNotFoundError extends Error {
  readonly candidates: ReadonlyArray<ResolvedSymbol>;
  constructor(query: string, candidates: ReadonlyArray<ResolvedSymbol>) {
    super(
      candidates.length === 0
        ? `no symbol matches "${query}"`
        : `ambiguous symbol "${query}" — ${candidates.length} matches`
    );
    this.candidates = candidates;
  }
}

interface Row {
  id: number;
  fq_name: string;
  name: string;
  path: string;
  start_line: number;
}

function toResolved(r: Row): ResolvedSymbol {
  return {
    id: r.id,
    fqName: r.fq_name,
    name: r.name,
    path: r.path,
    startLine: r.start_line,
  };
}

export function resolveSymbol(db: DatabaseSync, query: string): ResolvedSymbol {
  const asInt = Number.parseInt(query, 10);
  if (Number.isFinite(asInt) && String(asInt) === query.trim()) {
    const row = db
      .prepare(
        `SELECT s.id, s.fq_name, s.name, f.path, s.start_line
           FROM symbols s JOIN files f ON f.id = s.file_id
           WHERE s.id = ?`
      )
      .get(asInt) as unknown as Row | undefined;
    if (!row) throw new SymbolNotFoundError(query, []);
    return toResolved(row);
  }

  const exact = db
    .prepare(
      `SELECT s.id, s.fq_name, s.name, f.path, s.start_line
         FROM symbols s JOIN files f ON f.id = s.file_id
         WHERE s.fq_name = ? OR s.name = ?
         ORDER BY s.id LIMIT 25`
    )
    .all(query, query) as unknown as Row[];
  if (exact.length === 1) return toResolved(exact[0]!);
  if (exact.length > 1) {
    throw new SymbolNotFoundError(query, exact.map(toResolved));
  }

  const fuzzy = db
    .prepare(
      `SELECT s.id, s.fq_name, s.name, f.path, s.start_line
         FROM symbols s JOIN files f ON f.id = s.file_id
         WHERE s.fq_name LIKE ? OR s.name LIKE ?
         ORDER BY s.id LIMIT 25`
    )
    .all(`%${query}%`, `%${query}%`) as unknown as Row[];
  if (fuzzy.length === 1) return toResolved(fuzzy[0]!);
  throw new SymbolNotFoundError(query, fuzzy.map(toResolved));
}
