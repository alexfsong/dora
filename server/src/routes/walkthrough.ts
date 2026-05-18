import type { FastifyInstance } from "fastify";
import {
  generateWalkthrough,
  zoomIn,
  type WalkthroughKnobs,
  type WalkthroughStep,
} from "@dora/core";
import type { ServerContext } from "../types.js";

interface WalkthroughQuery {
  maxDepth?: string;
  minImportance?: string;
  pin?: string | string[];
  level?: string;
}

function parsePins(raw: string | string[] | undefined): number[] {
  if (raw === undefined) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  return arr
    .flatMap((s) => s.split(","))
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n));
}

export function registerWalkthroughRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Params: { symbol: string }; Querystring: WalkthroughQuery }>(
    "/walkthrough/:symbol",
    async (req, reply) => {
      const symbolId = Number.parseInt(req.params.symbol, 10);
      if (!Number.isFinite(symbolId)) {
        await reply.code(400).send({ error: "symbol must be an integer id" });
        return;
      }

      const maxDepthRaw =
        req.query.maxDepth !== undefined ? Number.parseInt(req.query.maxDepth, 10) : undefined;
      const minImportanceRaw =
        req.query.minImportance !== undefined
          ? Number.parseFloat(req.query.minImportance)
          : undefined;
      const pins = parsePins(req.query.pin);
      const level =
        req.query.level === "L1" ||
        req.query.level === "L2" ||
        req.query.level === "L3" ||
        req.query.level === "L4"
          ? req.query.level
          : undefined;
      const knobs: WalkthroughKnobs = {
        ...(maxDepthRaw !== undefined && Number.isFinite(maxDepthRaw)
          ? { maxDepth: maxDepthRaw }
          : {}),
        ...(minImportanceRaw !== undefined && Number.isFinite(minImportanceRaw)
          ? { minImportance: minImportanceRaw }
          : {}),
        ...(pins.length > 0 ? { pins } : {}),
        ...(level ? { level } : {}),
      };

      const { walkthrough, unreachablePins } = generateWalkthrough(ctx.db, symbolId, { knobs });
      return { walkthrough, unreachablePins };
    }
  );

  app.post<{ Body: { step?: WalkthroughStep } }>("/walkthrough/zoom", async (req, reply) => {
    const step = req.body?.step;
    if (!step || typeof step.symbolId !== "number" || typeof step.level !== "string") {
      await reply.code(400).send({ error: "body.step required (WalkthroughStep shape)" });
      return;
    }
    const result = zoomIn(ctx.db, step);
    if (!result.ok) {
      await reply.code(409).send({ error: "zoom-unavailable", reason: result.failure.reason });
      return;
    }
    return { walkthrough: result.child.walkthrough, unreachablePins: result.child.unreachablePins };
  });
}
