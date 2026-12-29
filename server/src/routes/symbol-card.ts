import type { FastifyInstance } from "fastify";
import type { ServerContext } from "../types.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

interface SymbolRow {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  community: number | null;
  docComment: string | null;
}

interface EdgeRow {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  resolution: string;
  siteStartLine: number;
}

export interface SymbolCard {
  symbol: SymbolRow;
  signature: string | null;
  importance: { rank: number | null; score: number };
  community: { id: number | null; siblingCount: number; label: string | null };
  calls: EdgeRow[]; // unique out-edges
  calledBy: EdgeRow[]; // unique in-edges
  tests: EdgeRow[]; // callers whose file marks a test (per language convention)
  metrics: { lines: number; outDegree: number; inDegree: number };
}

const TEST_PATH_RE =
  /(?:^|\/)_?tests?\/|_test\.(?:go|py|ts|tsx|js|jsx)$|\.test\.(?:ts|tsx|js|jsx)$|\.spec\.(?:ts|tsx|js|jsx)$|__tests__/i;

export function registerSymbolCardRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Params: { id: string } }>("/symbol/:id/card", async (req, reply) => {
    const symId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(symId)) {
      await reply.code(400).send({ error: "bad id" });
      return;
    }

    const sym = ctx.db
      .prepare(
        `SELECT s.id, s.name, s.fq_name AS fqName, s.kind,
                f.path AS filePath, s.start_line AS startLine, s.end_line AS endLine,
                COALESCE(p.score, 0) AS pr,
                c.community_id AS community,
                s.doc_comment AS docComment
           FROM symbols s
           JOIN files f ON f.id = s.file_id
           LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
           LEFT JOIN communities c ON c.symbol_id = s.id
          WHERE s.id = ?`
      )
      .get(symId) as unknown as SymbolRow | undefined;

    if (!sym) {
      await reply.code(404).send({ error: "symbol not found" });
      return;
    }

    // Rank for PR ordering across all symbols.
    const rankRow = ctx.db
      .prepare(`SELECT COUNT(*) + 1 AS rank FROM pagerank_scores WHERE score > ?`)
      .get(sym.pr) as { rank: number } | undefined;

    // Signature: extract first non-blank line of source span.
    let signature: string | null = null;
    try {
      const abs = resolve(ctx.repoPath, sym.filePath);
      const text = await readFile(abs, "utf8");
      const lines = text.split(/\r?\n/);
      for (let i = sym.startLine - 1; i < Math.min(lines.length, sym.startLine + 5); i++) {
        const ln = lines[i]?.trim();
        if (ln) {
          signature = ln;
          break;
        }
      }
    } catch {
      // best-effort
    }

    const outEdgesRaw = ctx.db
      .prepare(
        `SELECT s.id, s.name, s.fq_name AS fqName, s.kind,
                f.path AS filePath, s.start_line AS startLine, s.end_line AS endLine,
                COALESCE(p.score, 0) AS pr,
                e.resolution AS resolution,
                e.site_start_line AS siteStartLine
           FROM edges e
           JOIN symbols s ON s.id = e.to_symbol_id
           JOIN files f ON f.id = s.file_id
           LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
          WHERE e.from_symbol_id = ? AND e.kind = 'call'
          ORDER BY p.score DESC`
      )
      .all(symId) as unknown as EdgeRow[];

    const inEdgesRaw = ctx.db
      .prepare(
        `SELECT s.id, s.name, s.fq_name AS fqName, s.kind,
                f.path AS filePath, s.start_line AS startLine, s.end_line AS endLine,
                COALESCE(p.score, 0) AS pr,
                e.resolution AS resolution,
                e.site_start_line AS siteStartLine
           FROM edges e
           JOIN symbols s ON s.id = e.from_symbol_id
           JOIN files f ON f.id = s.file_id
           LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
          WHERE e.to_symbol_id = ? AND e.kind = 'call'
          ORDER BY p.score DESC`
      )
      .all(symId) as unknown as EdgeRow[];

    // Dedupe by target id (multiple call sites collapse).
    const dedupe = (rows: EdgeRow[]): EdgeRow[] => {
      const seen = new Set<number>();
      const out: EdgeRow[] = [];
      for (const r of rows) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        out.push(r);
      }
      return out;
    };
    const calls = dedupe(outEdgesRaw).slice(0, 20);
    const allInbound = dedupe(inEdgesRaw);
    const tests = allInbound.filter((r) => TEST_PATH_RE.test(r.filePath)).slice(0, 10);
    const calledBy = allInbound.filter((r) => !TEST_PATH_RE.test(r.filePath)).slice(0, 20);

    // Community sibling count + label (top-3 names from same community by PR).
    let communityInfo: SymbolCard["community"] = {
      id: sym.community,
      siblingCount: 0,
      label: null,
    };
    if (sym.community != null) {
      const siblings = ctx.db
        .prepare(
          `SELECT s.name, COALESCE(p.score, 0) AS pr
             FROM communities c
             JOIN symbols s ON s.id = c.symbol_id
             LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
            WHERE c.community_id = ?
            ORDER BY pr DESC
            LIMIT 5`
        )
        .all(sym.community) as { name: string; pr: number }[];
      const count = (
        ctx.db
          .prepare(`SELECT COUNT(*) AS n FROM communities WHERE community_id = ?`)
          .get(sym.community) as { n: number }
      ).n;
      communityInfo = {
        id: sym.community,
        siblingCount: count,
        label: siblings
          .slice(0, 3)
          .map((s) => s.name)
          .join(" · "),
      };
    }

    const card: SymbolCard = {
      symbol: sym,
      signature,
      importance: { rank: rankRow?.rank ?? null, score: sym.pr },
      community: communityInfo,
      calls,
      calledBy,
      tests,
      metrics: {
        lines: Math.max(1, sym.endLine - sym.startLine + 1),
        outDegree: outEdgesRaw.length,
        inDegree: inEdgesRaw.length,
      },
    };
    return card;
  });
}
