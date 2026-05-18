import type { FastifyInstance } from "fastify";
import { getTopByPagerank, getEntryPoints } from "@dora/core";
import type { ServerContext } from "../types.js";

interface GraphLevelQuery {
  limit?: string;
}

export function registerGraphRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Params: { n: string }; Querystring: GraphLevelQuery }>(
    "/graph/level/:n",
    async (req, reply) => {
      const n = Number.parseInt(req.params.n, 10);
      if (![1, 2, 3, 4].includes(n)) {
        await reply.code(400).send({ error: "level must be 1..4" });
        return;
      }
      const limit = Math.min(Math.max(Number.parseInt(req.query.limit ?? "50", 10) || 50, 1), 500);
      const top = getTopByPagerank(ctx.db, limit);

      const nodes = top.map((row) => {
        const sym = ctx.db
          .prepare(
            `SELECT s.id, s.name, s.fq_name, s.kind, f.path AS file_path,
                    s.start_line, s.end_line
               FROM symbols s
               JOIN files f ON f.id = s.file_id
              WHERE s.id = ?`
          )
          .get(row.symbolId) as
          | {
              id: number;
              name: string;
              fq_name: string;
              kind: string;
              file_path: string;
              start_line: number;
              end_line: number;
            }
          | undefined;
        return {
          symbolId: row.symbolId,
          score: row.score,
          name: sym?.name ?? null,
          fqName: sym?.fq_name ?? null,
          kind: sym?.kind ?? null,
          span: sym
            ? { filePath: sym.file_path, startLine: sym.start_line, endLine: sym.end_line }
            : null,
        };
      });

      return {
        level: `L${n}`,
        limit,
        nodes,
      };
    }
  );

  app.get("/entry-points", async () => {
    const eps = getEntryPoints(ctx.db);
    const entries = eps.map((ep) => {
      const sym = ctx.db
        .prepare(
          `SELECT s.name, s.fq_name, s.kind, f.path AS file_path, s.start_line, s.end_line
             FROM symbols s JOIN files f ON f.id = s.file_id WHERE s.id = ?`
        )
        .get(ep.symbolId) as
        | {
            name: string;
            fq_name: string;
            kind: string;
            file_path: string;
            start_line: number;
            end_line: number;
          }
        | undefined;
      return {
        symbolId: ep.symbolId,
        entryKind: ep.kind,
        source: ep.source,
        framework: ep.framework ?? null,
        name: sym?.name ?? null,
        fqName: sym?.fq_name ?? null,
        kind: sym?.kind ?? null,
        span: sym
          ? { filePath: sym.file_path, startLine: sym.start_line, endLine: sym.end_line }
          : null,
      };
    });
    return { entries };
  });

  app.get<{ Querystring: { limit?: string } }>("/graph/modules", async (req) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit ?? "200", 10) || 200, 1), 1000);
    const nodes = ctx.db
      .prepare(`SELECT id, path, language FROM files ORDER BY id LIMIT ?`)
      .all(limit) as { id: number; path: string; language: string | null }[];
    const edges = ctx.db
      .prepare(
        `SELECT DISTINCT
            sf.id AS from_file,
            tf.id AS to_file
           FROM edges e
           JOIN symbols ss ON ss.id = e.from_symbol_id
           JOIN symbols ts ON ts.id = e.to_symbol_id
           JOIN files sf ON sf.id = ss.file_id
           JOIN files tf ON tf.id = ts.file_id
          WHERE sf.id != tf.id AND e.kind IN ('import','call')`
      )
      .all() as { from_file: number; to_file: number }[];
    return { nodes, edges };
  });
}
