import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  discoverRepo,
  sha256OfBuffer,
  loadCallGraph,
  loadImportGraph,
  pageRank,
  louvain,
  folderHierarchyPrior,
  mergeEntryPoints,
  detectHeuristicEntryPoints,
  persistPagerank,
  persistCommunities,
  persistEntryPoints,
  type EntryPointRecord,
  type NodeId,
} from "@dora/core";
import {
  detectLanguage,
  parseSource,
  type ParseResult,
  type ParsedSymbol,
  type Span,
  type SupportedLanguage,
} from "@dora/parsers";

export interface IngestOptions {
  readonly root: string;
  readonly db: DatabaseSync;
  readonly runId?: string;
  readonly onProgress?: (event: IngestProgress) => void;
  readonly maxFiles?: number;
}

export type IngestProgress =
  | { readonly type: "discovered"; readonly count: number }
  | {
      readonly type: "parsed";
      readonly path: string;
      readonly index: number;
      readonly total: number;
    }
  | { readonly type: "scored"; readonly phase: "pagerank" | "louvain" | "entry-points" };

export interface IngestReport {
  readonly runId: string;
  readonly fileCount: number;
  readonly symbolCount: number;
  readonly edgeCount: number;
  readonly entryPointCount: number;
  readonly unparsable: ReadonlyArray<string>;
}

interface SymbolPosition {
  readonly id: number;
  readonly span: Span;
}

function newRunId(): string {
  return `ingest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clearRepoTables(db: DatabaseSync): void {
  db.exec(`
    DELETE FROM ingestion_reports;
    DELETE FROM edges;
    DELETE FROM symbols;
    DELETE FROM files;
    DELETE FROM pagerank_scores;
    DELETE FROM communities;
    DELETE FROM entry_points;
  `);
}

function insertFile(
  db: DatabaseSync,
  path: string,
  hash: string,
  lang: string,
  size: number
): number {
  const stmt = db.prepare(
    `INSERT INTO files (path, content_hash, language, byte_size, last_indexed_at)
       VALUES (?, ?, ?, ?, ?)
       RETURNING id`
  );
  const row = stmt.get(path, hash, lang, size, Date.now()) as { id: number };
  return row.id;
}

function insertSymbol(db: DatabaseSync, fileId: number, sym: ParsedSymbol): number {
  const fqName = sym.name;
  const stmt = db.prepare(
    `INSERT INTO symbols (file_id, kind, name, fq_name,
        start_line, start_col, end_line, end_col, byte_start, byte_end, doc_comment)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING id`
  );
  const row = stmt.get(
    fileId,
    sym.kind,
    sym.name,
    fqName,
    sym.span.startLine,
    sym.span.startCol,
    sym.span.endLine,
    sym.span.endCol,
    sym.span.byteStart,
    sym.span.byteEnd,
    sym.docComment ?? null
  ) as { id: number };
  return row.id;
}

function insertEdge(
  db: DatabaseSync,
  from: number,
  to: number,
  kind: string,
  resolution: "static" | "inferred",
  siteFileId: number,
  site: Span,
  candidates?: ReadonlyArray<number>
): void {
  const stmt = db.prepare(
    `INSERT INTO edges (from_symbol_id, to_symbol_id, kind, resolution,
        site_file_id, site_start_line, site_start_col, site_end_line, site_end_col, candidate_targets)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  stmt.run(
    from,
    to,
    kind,
    resolution,
    siteFileId,
    site.startLine,
    site.startCol,
    site.endLine,
    site.endCol,
    candidates && candidates.length > 0 ? JSON.stringify(candidates) : null
  );
}

function logReport(
  db: DatabaseSync,
  runId: string,
  filePath: string | null,
  level: "info" | "warn" | "error",
  category: string,
  message: string
): void {
  db.prepare(
    `INSERT INTO ingestion_reports (run_id, file_path, level, category, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
  ).run(runId, filePath, level, category, message, Date.now());
}

function selectSiteSymbol(symbolsInFile: ReadonlyArray<SymbolPosition>, site: Span): number | null {
  let best: SymbolPosition | null = null;
  for (const s of symbolsInFile) {
    if (s.span.byteStart <= site.byteStart && s.span.byteEnd >= site.byteEnd) {
      if (!best || s.span.byteEnd - s.span.byteStart < best.span.byteEnd - best.span.byteStart) {
        best = s;
      }
    }
  }
  return best?.id ?? null;
}

export async function ingestRepo(opts: IngestOptions): Promise<IngestReport> {
  const root = resolve(opts.root);
  const runId = opts.runId ?? newRunId();
  const onProgress = opts.onProgress ?? (() => {});

  clearRepoTables(opts.db);

  const discovery = await discoverRepo({ root });
  const candidate = discovery.files.filter((p) => detectLanguage(p) !== null);
  const files = opts.maxFiles ? candidate.slice(0, opts.maxFiles) : candidate;
  onProgress({ type: "discovered", count: files.length });

  const parsed: Array<{
    relPath: string;
    language: SupportedLanguage;
    fileId: number;
    result: ParseResult;
    symbolPositions: SymbolPosition[];
    symbolByName: Map<string, number[]>;
  }> = [];
  const unparsable: string[] = [];
  const globalSymbolByName = new Map<string, number[]>();

  opts.db.exec("BEGIN");
  try {
    for (let i = 0; i < files.length; i++) {
      const rel = files[i]!;
      const abs = join(root, rel);
      let buf: Buffer;
      try {
        buf = await readFile(abs);
      } catch (err) {
        unparsable.push(rel);
        logReport(opts.db, runId, rel, "warn", "read-failed", (err as Error).message);
        continue;
      }
      const text = buf.toString("utf8");
      const language = detectLanguage(rel)!;
      let result: ParseResult;
      try {
        result = await parseSource({ language, source: text });
      } catch (err) {
        unparsable.push(rel);
        logReport(opts.db, runId, rel, "warn", "parse-failed", (err as Error).message);
        continue;
      }

      const fileId = insertFile(opts.db, rel, sha256OfBuffer(buf), language, buf.byteLength);
      const symbolPositions: SymbolPosition[] = [];
      const symbolByName = new Map<string, number[]>();
      for (const sym of result.symbols) {
        const id = insertSymbol(opts.db, fileId, sym);
        symbolPositions.push({ id, span: sym.span });
        const bucket = symbolByName.get(sym.name) ?? [];
        bucket.push(id);
        symbolByName.set(sym.name, bucket);
        const g = globalSymbolByName.get(sym.name) ?? [];
        g.push(id);
        globalSymbolByName.set(sym.name, g);
      }
      for (const err of result.errors) {
        logReport(
          opts.db,
          runId,
          rel,
          "warn",
          "parse-error",
          `${err.nodeType} @ ${err.span.startLine}:${err.span.startCol}`
        );
      }
      parsed.push({ relPath: rel, language, fileId, result, symbolPositions, symbolByName });
      onProgress({ type: "parsed", path: rel, index: i + 1, total: files.length });
    }

    let edgeCount = 0;
    for (const p of parsed) {
      for (const ref of p.result.references) {
        const fromId = selectSiteSymbol(p.symbolPositions, ref.site);
        if (fromId === null) continue;

        const local = p.symbolByName.get(ref.name) ?? [];
        const global = globalSymbolByName.get(ref.name) ?? [];
        const candidates = local.length > 0 ? local : global;
        if (candidates.length === 0) continue;
        const toId = candidates[0]!;
        const rest = candidates.slice(1);
        insertEdge(opts.db, fromId, toId, "call", "inferred", p.fileId, ref.site, rest);
        edgeCount += 1;
      }
    }

    const staticEPs: EntryPointRecord[] = [];
    for (const p of parsed) {
      for (const ep of p.result.entryPoints) {
        const fromId = selectSiteSymbol(p.symbolPositions, ep.span);
        if (fromId === null) continue;
        staticEPs.push({
          symbolId: fromId,
          kind: ep.kind,
          source: "static",
          ...(ep.framework ? { framework: ep.framework } : {}),
        });
      }
    }

    opts.db.exec("COMMIT");

    onProgress({ type: "scored", phase: "pagerank" });
    const callGraph = loadCallGraph(opts.db);
    const pr = pageRank(callGraph, { maxIterations: 30 });
    persistPagerank(opts.db, pr.scores, runId);

    onProgress({ type: "scored", phase: "louvain" });
    const importGraph = loadImportGraph(opts.db);
    if (importGraph.nodes.length > 0) {
      const symbolPaths = new Map<NodeId, string>();
      const pathRows = opts.db
        .prepare(
          `SELECT s.id AS id, f.path AS path FROM symbols s JOIN files f ON f.id = s.file_id`
        )
        .all() as Array<{ id: number; path: string }>;
      for (const r of pathRows) symbolPaths.set(r.id, r.path);
      const prior = folderHierarchyPrior(symbolPaths, 2);
      const lv = louvain(importGraph, { initialAssignment: prior });
      persistCommunities(opts.db, lv, runId);
    }

    onProgress({ type: "scored", phase: "entry-points" });
    const symbolKinds = new Map<NodeId, string>();
    const kindRows = opts.db.prepare(`SELECT id, kind FROM symbols`).all() as Array<{
      id: number;
      kind: string;
    }>;
    for (const r of kindRows) symbolKinds.set(r.id, r.kind);
    const heuristic = detectHeuristicEntryPoints(callGraph, symbolKinds);
    const eps = mergeEntryPoints(staticEPs, heuristic);
    persistEntryPoints(opts.db, eps, runId);

    return {
      runId,
      fileCount: parsed.length,
      symbolCount: parsed.reduce((n, p) => n + p.result.symbols.length, 0),
      edgeCount,
      entryPointCount: eps.length,
      unparsable,
    };
  } catch (err) {
    try {
      opts.db.exec("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  }
}
