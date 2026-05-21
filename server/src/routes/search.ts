import type { FastifyInstance } from "fastify";
import type { ServerContext } from "../types.js";

interface SearchRow {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
}

export interface SearchHit extends SearchRow {
  score: number;
  matchReason: "exact" | "prefix" | "substring" | "fqname" | "file";
}

export function registerSearchRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Querystring: { q?: string; limit?: string } }>("/search", async (req) => {
    const q = (req.query.q ?? "").trim();
    const limit = Math.min(Math.max(Number(req.query.limit ?? 25), 1), 100);
    if (q.length < 1) return { query: q, hits: [] };

    const qLower = q.toLowerCase();
    const like = `%${q}%`;
    const prefix = `${q}%`;

    // Pull a candidate set via LIKE filters. Tight upper bound because we re-rank in JS.
    const rows = ctx.db
      .prepare(
        `SELECT s.id, s.name, s.fq_name AS fqName, s.kind,
                f.path AS filePath, s.start_line AS startLine, s.end_line AS endLine,
                COALESCE(p.score, 0) AS pr
           FROM symbols s
           JOIN files f ON f.id = s.file_id
           LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
          WHERE s.name LIKE ? COLLATE NOCASE
             OR s.fq_name LIKE ? COLLATE NOCASE
             OR f.path LIKE ? COLLATE NOCASE
          LIMIT 400`,
      )
      .all(like, like, like) as unknown as SearchRow[];

    const hits: SearchHit[] = rows.map((r) => {
      const nameLower = r.name.toLowerCase();
      const fqLower = r.fqName.toLowerCase();
      const pathLower = r.filePath.toLowerCase();

      let base = 0;
      let reason: SearchHit["matchReason"] = "file";
      if (nameLower === qLower) {
        base = 100;
        reason = "exact";
      } else if (nameLower.startsWith(qLower)) {
        base = 60;
        reason = "prefix";
      } else if (nameLower.includes(qLower)) {
        base = 30;
        reason = "substring";
      } else if (fqLower.includes(qLower)) {
        base = 15;
        reason = "fqname";
      } else if (pathLower.includes(qLower)) {
        base = 8;
        reason = "file";
      }

      // PR is ~0.001..0.1 — multiplier 1..2.
      const weighted = base * (1 + r.pr * 10);
      return { ...r, score: weighted, matchReason: reason };
    });

    hits.sort((a, b) => b.score - a.score);
    return { query: q, hits: hits.slice(0, limit) };
  });
}
