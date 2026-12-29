import type { FastifyInstance } from "fastify";
import {
  generateWalkthrough,
  zoomIn,
  type WalkthroughKnobs,
  type WalkthroughStep,
} from "@dora/core";
import type { ServerContext } from "../types.js";
import { loadMacro, subsystemForSymbol, subsystemForFile } from "../lib/macro-lookup.js";

interface EnrichedStep extends WalkthroughStep {
  symbolName?: string;
  symbolKind?: string;
  subsystemName?: string;
  subsystemRole?: string;
  fromSymbolName?: string;
  docComment?: string;
}

function enrichSteps(ctx: ServerContext, steps: ReadonlyArray<WalkthroughStep>): EnrichedStep[] {
  if (steps.length === 0) return [];
  const ids = new Set<number>();
  for (const s of steps) {
    ids.add(s.symbolId);
    if (s.edge?.fromSymbolId) ids.add(s.edge.fromSymbolId);
  }
  const idList = [...ids];
  const placeholders = idList.map(() => "?").join(",");
  const rows = ctx.db
    .prepare(
      `SELECT id, name, kind, doc_comment AS docComment FROM symbols WHERE id IN (${placeholders})`
    )
    .all(...idList) as { id: number; name: string; kind: string; docComment: string | null }[];
  const byId = new Map<number, { name: string; kind: string; docComment: string | null }>();
  for (const r of rows) byId.set(r.id, { name: r.name, kind: r.kind, docComment: r.docComment });

  const macro = loadMacro(ctx.repoPath);
  return steps.map((s) => {
    const self = byId.get(s.symbolId);
    const sub = subsystemForSymbol(macro, s.symbolId) ?? subsystemForFile(macro, s.span.filePath);
    const fromSym = s.edge?.fromSymbolId ? byId.get(s.edge.fromSymbolId) : undefined;
    return {
      ...s,
      ...(self ? { symbolName: self.name, symbolKind: self.kind } : {}),
      ...(self?.docComment ? { docComment: self.docComment } : {}),
      ...(sub ? { subsystemName: sub.name, subsystemRole: sub.role } : {}),
      ...(fromSym ? { fromSymbolName: fromSym.name } : {}),
    };
  });
}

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
      return {
        walkthrough: { ...walkthrough, steps: enrichSteps(ctx, walkthrough.steps) },
        unreachablePins,
      };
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
    return {
      walkthrough: {
        ...result.child.walkthrough,
        steps: enrichSteps(ctx, result.child.walkthrough.steps),
      },
      unreachablePins: result.child.unreachablePins,
    };
  });
}
