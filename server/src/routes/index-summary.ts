import type { FastifyInstance } from "fastify";
import type { ServerContext } from "../types.js";

export function registerIndexRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get("/index/summary", async () => {
    const stats = ctx.db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM files)         AS file_count,
           (SELECT COUNT(*) FROM symbols)       AS symbol_count,
           (SELECT COUNT(*) FROM edges)         AS edge_count,
           (SELECT COUNT(*) FROM entry_points)  AS entry_count,
           (SELECT MAX(last_indexed_at) FROM files) AS last_indexed_at`
      )
      .get() as {
      file_count: number;
      symbol_count: number;
      edge_count: number;
      entry_count: number;
      last_indexed_at: number | null;
    };

    const langs = ctx.db
      .prepare(`SELECT language, COUNT(*) AS n FROM files GROUP BY language ORDER BY n DESC`)
      .all() as { language: string; n: number }[];

    return {
      repoPath: ctx.repoPath,
      lastIndexedAt: stats.last_indexed_at,
      fileCount: stats.file_count,
      symbolCount: stats.symbol_count,
      edgeCount: stats.edge_count,
      entryPointCount: stats.entry_count,
      langs: langs.map((l) => ({ language: l.language, files: l.n })),
    };
  });
}
