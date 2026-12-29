import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

export interface SymbolDigest {
  symbolId: number;
  filePath: string;
  line: number;
  name: string;
  kind: string;
  signature: string | undefined;
  docLine: string | undefined;
}

export interface DigestRow {
  id: number;
  name: string;
  kind: string;
  filePath: string;
  startLine: number;
  docComment: string | null;
}

function firstNonBlank(text: string): string | undefined {
  for (const line of text.split(/\r?\n/, 6)) {
    const t = line.trim();
    if (t) return t;
  }
  return undefined;
}

function readSignature(repoPath: string, filePath: string, startLine: number): string | undefined {
  try {
    const abs = resolve(repoPath, filePath);
    const text = readFileSync(abs, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = startLine - 1; i < Math.min(lines.length, startLine + 5); i++) {
      const t = lines[i]?.trim();
      if (t) return t;
    }
  } catch {
    // best-effort
  }
  return undefined;
}

export function toDigest(repoPath: string, row: DigestRow): SymbolDigest {
  const doc = row.docComment ?? undefined;
  return {
    symbolId: row.id,
    filePath: row.filePath,
    line: row.startLine,
    name: row.name,
    kind: row.kind,
    signature: readSignature(repoPath, row.filePath, row.startLine),
    docLine: doc ? firstNonBlank(doc) : undefined,
  };
}

export function fetchSymbolDigests(
  db: DatabaseSync,
  repoPath: string,
  symbolIds: number[]
): SymbolDigest[] {
  if (symbolIds.length === 0) return [];
  const placeholders = symbolIds.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT s.id, s.name, s.kind, f.path AS filePath,
              s.start_line AS startLine, s.doc_comment AS docComment
         FROM symbols s
         JOIN files f ON f.id = s.file_id
        WHERE s.id IN (${placeholders})`
    )
    .all(...symbolIds) as unknown as DigestRow[];
  return rows.map((r) => toDigest(repoPath, r));
}

export function findSymbolBySpan(
  db: DatabaseSync,
  filePath: string,
  startLine: number,
  endLine: number
): { id: number } | undefined {
  return db
    .prepare(
      `SELECT s.id
         FROM symbols s
         JOIN files f ON f.id = s.file_id
        WHERE f.path = ? AND s.start_line <= ? AND s.end_line >= ?
        ORDER BY (s.end_line - s.start_line) ASC
        LIMIT 1`
    )
    .get(filePath, startLine, endLine) as { id: number } | undefined;
}

export function neighborCallers(db: DatabaseSync, symbolId: number, limit: number): number[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT e.from_symbol_id AS id, COALESCE(p.score, 0) AS pr
         FROM edges e
         LEFT JOIN pagerank_scores p ON p.symbol_id = e.from_symbol_id
        WHERE e.to_symbol_id = ? AND e.kind = 'call'
        ORDER BY pr DESC
        LIMIT ?`
    )
    .all(symbolId, limit) as { id: number; pr: number }[];
  return rows.map((r) => r.id);
}

export function neighborCallees(db: DatabaseSync, symbolId: number, limit: number): number[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT e.to_symbol_id AS id, COALESCE(p.score, 0) AS pr
         FROM edges e
         LEFT JOIN pagerank_scores p ON p.symbol_id = e.to_symbol_id
        WHERE e.from_symbol_id = ? AND e.kind = 'call'
        ORDER BY pr DESC
        LIMIT ?`
    )
    .all(symbolId, limit) as { id: number; pr: number }[];
  return rows.map((r) => r.id);
}

const IDENT_RE = /\b[A-Za-z_][A-Za-z0-9_]{2,}\b/g;
const COMMON_KEYWORDS = new Set([
  "func",
  "return",
  "var",
  "const",
  "type",
  "struct",
  "interface",
  "package",
  "import",
  "for",
  "if",
  "else",
  "switch",
  "case",
  "default",
  "break",
  "continue",
  "range",
  "map",
  "chan",
  "select",
  "go",
  "defer",
  "fallthrough",
  "goto",
  "make",
  "new",
  "len",
  "cap",
  "append",
  "copy",
  "delete",
  "panic",
  "recover",
  "nil",
  "true",
  "false",
  "string",
  "int",
  "bool",
  "float",
  "byte",
  "rune",
  "error",
  "this",
  "self",
  "def",
  "class",
  "lambda",
  "yield",
  "from",
  "as",
  "with",
  "while",
  "pass",
  "raise",
  "try",
  "except",
  "finally",
  "function",
  "let",
  "void",
  "null",
  "undefined",
  "async",
  "await",
  "throw",
  "catch",
  "public",
  "private",
  "protected",
  "static",
  "abstract",
  "implements",
]);

export function extractIdentifiersFromSpan(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(IDENT_RE)) {
    const tok = m[0];
    if (COMMON_KEYWORDS.has(tok)) continue;
    out.add(tok);
  }
  return [...out];
}

export function resolveReferencedSymbols(
  db: DatabaseSync,
  spanText: string,
  excludeIds: ReadonlyArray<number>,
  limit: number
): number[] {
  const idents = extractIdentifiersFromSpan(spanText);
  if (idents.length === 0) return [];
  const placeholders = idents.map(() => "?").join(",");
  const exclude = new Set(excludeIds);
  const rows = db
    .prepare(
      `SELECT s.id, COALESCE(p.score, 0) AS pr
         FROM symbols s
         LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
        WHERE s.name IN (${placeholders})
        ORDER BY pr DESC`
    )
    .all(...idents) as { id: number; pr: number }[];
  const out: number[] = [];
  for (const r of rows) {
    if (exclude.has(r.id)) continue;
    out.push(r.id);
    if (out.length >= limit) break;
  }
  return out;
}
