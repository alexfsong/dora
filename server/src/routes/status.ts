import type { FastifyInstance } from "fastify";
import type { ServerContext } from "../types.js";

export function registerStatusRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get("/status", async () => {
    const lastIndexed =
      (
        ctx.db.prepare(`SELECT MAX(last_indexed_at) AS t FROM files`).get() as
          | { t: number | null }
          | undefined
      )?.t ?? null;
    return {
      version: ctx.version,
      repoPath: ctx.repoPath,
      provider: { id: ctx.llm.id, modelId: ctx.llm.defaultModelId },
      outboundCalls: { session: ctx.counter.session(), lifetime: ctx.counter.lifetime() },
      indexState: { lastIndexedAt: lastIndexed },
    };
  });

  app.get("/csrf", async () => {
    return { token: ctx.csrfToken };
  });
}
