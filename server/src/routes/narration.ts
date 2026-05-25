import type { FastifyInstance, FastifyReply } from "fastify";
import { basename, resolve as resolvePathJoin } from "node:path";
import { readFileSync } from "node:fs";
import {
  narrate,
  hashContent,
  clearNarrationCache,
  type NeighborRef,
  type PromptInput,
  type SpanInput,
  type WalkPosition,
} from "@dora/llm";
import type { ServerContext } from "../types.js";
import { loadMacro, loadIdentity, subsystemForFile, subsystemForSymbol } from "../lib/macro-lookup.js";
import {
  fetchSymbolDigests,
  findSymbolBySpan,
  neighborCallees,
  neighborCallers,
  resolveReferencedSymbols,
  type SymbolDigest,
} from "../lib/digest.js";

const MAX_CALLERS = 5;
const MAX_CALLEES = 5;
const MAX_REFS = 5;
const MAX_SIBLINGS = 4;

function deriveModuleSummary(ctx: ServerContext, filePath: string): string | undefined {
  const macro = loadMacro(ctx.repoPath);
  const ident = loadIdentity(ctx.repoPath);
  if (!macro && !ident) return undefined;
  const sub = subsystemForFile(macro, filePath);
  const subPart = sub
    ? ` Subsystem: ${sub.name} (${sub.role})${sub.purpose ? ` — ${sub.purpose}` : ""}.`
    : "";
  const repoPart = ident
    ? `Repo: ${ident.name}${ident.description ? ` — ${ident.description.slice(0, 240)}` : ""}.`
    : "";
  const filePart = ` File: ${basename(filePath)}.`;
  const out = `${repoPart}${subPart}${filePart}`.trim();
  return out.length > 0 ? out : undefined;
}

interface NarrationStatusQuery {
  stepOrSymbolId?: string;
  currentHash?: string;
}

interface NarrationBody {
  stepOrSymbolId?: string;
  span?: SpanInput;
  callers?: PromptInput["callers"];
  callees?: PromptInput["callees"];
  moduleSummary?: string;
  docComment?: string;
  walkPosition?: WalkPosition;
}

function lookupDocComment(ctx: ServerContext, span: SpanInput): string | undefined {
  const row = ctx.db
    .prepare(
      `SELECT s.doc_comment AS docComment
         FROM symbols s
         JOIN files f ON f.id = s.file_id
        WHERE f.path = ? AND s.start_line <= ? AND s.end_line >= ?
        ORDER BY (s.end_line - s.start_line) ASC
        LIMIT 1`
    )
    .get(span.filePath, span.startLine, span.endLine) as { docComment: string | null } | undefined;
  return row?.docComment ?? undefined;
}

function digestToRef(d: SymbolDigest): NeighborRef {
  return {
    filePath: d.filePath,
    line: d.line,
    name: d.name,
    kind: d.kind,
    ...(d.signature ? { signature: d.signature } : {}),
    ...(d.docLine ? { docLine: d.docLine } : {}),
  };
}

interface BuiltContext {
  callers: NeighborRef[];
  callees: NeighborRef[];
  references: NeighborRef[];
  siblings: NeighborRef[];
  selfId?: number;
}

function buildContext(ctx: ServerContext, span: SpanInput): BuiltContext {
  const self = findSymbolBySpan(ctx.db, span.filePath, span.startLine, span.endLine);
  const selfId = self?.id;
  const usedIds = new Set<number>();
  if (selfId) usedIds.add(selfId);

  const callers = selfId ? neighborCallers(ctx.db, selfId, MAX_CALLERS) : [];
  for (const id of callers) usedIds.add(id);
  const callees = selfId ? neighborCallees(ctx.db, selfId, MAX_CALLEES) : [];
  for (const id of callees) usedIds.add(id);

  const refs = resolveReferencedSymbols(ctx.db, span.text, [...usedIds], MAX_REFS);
  for (const id of refs) usedIds.add(id);

  let siblings: number[] = [];
  if (selfId) {
    const macro = loadMacro(ctx.repoPath);
    const sub = subsystemForSymbol(macro, selfId);
    if (sub) {
      siblings = sub.members
        .filter((m) => !usedIds.has(m.id))
        .slice(0, MAX_SIBLINGS * 2)
        .map((m) => m.id);
    }
  }

  const callerDigests = fetchSymbolDigests(ctx.db, ctx.repoPath, callers);
  const calleeDigests = fetchSymbolDigests(ctx.db, ctx.repoPath, callees);
  const refDigests = fetchSymbolDigests(ctx.db, ctx.repoPath, refs);
  const sibDigests = fetchSymbolDigests(ctx.db, ctx.repoPath, siblings).slice(0, MAX_SIBLINGS);

  return {
    callers: callerDigests.map(digestToRef),
    callees: calleeDigests.map(digestToRef),
    references: refDigests.map(digestToRef),
    siblings: sibDigests.map(digestToRef),
    ...(selfId !== undefined ? { selfId } : {}),
  };
}

interface ChatBody extends NarrationBody {
  question?: string;
}

function writeSse(reply: FastifyReply, event: string, data: unknown): void {
  reply.raw.write(`event: ${event}\n`);
  reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
}

function citationOpts(repoPath: string): {
  resolvePath: (p: string) => string;
  readFileText: (abs: string) => string | null;
} {
  return {
    resolvePath: (p) => resolvePathJoin(repoPath, p),
    readFileText: (abs) => {
      try {
        return readFileSync(abs, "utf8");
      } catch {
        return null;
      }
    },
  };
}

function setSseHeaders(reply: FastifyReply): void {
  reply.raw.setHeader("content-type", "text/event-stream");
  reply.raw.setHeader("cache-control", "no-cache");
  reply.raw.setHeader("connection", "keep-alive");
  reply.raw.setHeader("x-accel-buffering", "no");
}

export function registerNarrationRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Querystring: NarrationStatusQuery }>("/narration/status", async (req, reply) => {
    const id = req.query.stepOrSymbolId;
    if (!id) {
      await reply.code(400).send({ error: "stepOrSymbolId required" });
      return;
    }
    const row = ctx.db
      .prepare(
        `SELECT content_hash, model_id, prompt_version, status, created_at
           FROM narration_cache
          WHERE step_or_symbol_id = ?
          ORDER BY created_at DESC
          LIMIT 1`
      )
      .get(id) as
      | {
          content_hash: string;
          model_id: string;
          prompt_version: string;
          status: string;
          created_at: number;
        }
      | undefined;
    if (!row) return { cached: false, stale: false };
    const stale = req.query.currentHash ? row.content_hash !== req.query.currentHash : false;
    return {
      cached: true,
      stale,
      cachedContentHash: row.content_hash,
      modelId: row.model_id,
      promptVersion: row.prompt_version,
      status: row.status,
      createdAt: row.created_at,
    };
  });

  app.post<{ Body: { stepOrSymbolId?: string } }>("/narration/refresh", async (req, reply) => {
    const id = req.body?.stepOrSymbolId;
    if (!id) {
      await reply.code(400).send({ error: "stepOrSymbolId required" });
      return;
    }
    const cleared = clearNarrationCache(ctx.db, id);
    return { cleared };
  });

  app.post<{ Body: { text?: string } }>("/narration/hash", async (req, reply) => {
    const text = req.body?.text;
    if (typeof text !== "string") {
      await reply.code(400).send({ error: "text required" });
      return;
    }
    return { hash: hashContent(text) };
  });

  app.post<{ Body: NarrationBody }>("/narration", async (req, reply) => {
    if (!req.body?.span || !req.body.stepOrSymbolId) {
      await reply.code(400).send({ error: "span + stepOrSymbolId required" });
      return;
    }
    setSseHeaders(reply);
    reply.hijack();

    const moduleSummary =
      req.body.moduleSummary ?? deriveModuleSummary(ctx, req.body.span.filePath);
    const docComment = req.body.docComment ?? lookupDocComment(ctx, req.body.span);

    const userCallers = req.body.callers;
    const userCallees = req.body.callees;
    const built = !userCallers && !userCallees ? buildContext(ctx, req.body.span) : null;

    const input: PromptInput = {
      span: req.body.span,
      callers: userCallers ?? built?.callers ?? [],
      callees: userCallees ?? built?.callees ?? [],
      ...(built?.references && built.references.length > 0
        ? { references: built.references }
        : {}),
      ...(built?.siblings && built.siblings.length > 0 ? { siblings: built.siblings } : {}),
      ...(req.body.walkPosition ? { walkPosition: req.body.walkPosition } : {}),
      ...(moduleSummary ? { moduleSummary } : {}),
      ...(docComment ? { docComment } : {}),
    };
    try {
      const result = await narrate(ctx.llm, input, {
        cache: { db: ctx.db, stepOrSymbolId: req.body.stepOrSymbolId },
        ...citationOpts(ctx.repoPath),
      });
      writeSse(reply, "token", { text: result.text });
      for (const c of result.citations) {
        writeSse(reply, "citation", {
          path: c.filePath,
          startLine: c.startLine,
          endLine: c.endLine,
        });
      }
      writeSse(reply, "postcheck", {
        status: result.status,
        ...(result.degradedReason ? { degradedReason: result.degradedReason } : {}),
        ...(result.failures
          ? {
              failures: result.failures.map((f) => ({
                reason: f.reason,
                path: f.citation.filePath,
                startLine: f.citation.startLine,
                endLine: f.citation.endLine,
              })),
            }
          : {}),
      });
      writeSse(reply, "done", {
        attempts: result.attempts,
        modelId: result.modelId,
        promptVersion: result.promptVersion,
        status: result.status,
        ...(result.degradedReason ? { degradedReason: result.degradedReason } : {}),
      });
    } catch (err) {
      writeSse(reply, "error", { message: (err as Error).message });
    } finally {
      reply.raw.end();
    }
  });

  app.post<{ Body: ChatBody }>("/chat", async (req, reply) => {
    if (!req.body?.span || !req.body.question) {
      await reply.code(400).send({ error: "span + question required" });
      return;
    }
    setSseHeaders(reply);
    reply.hijack();

    const moduleSummary =
      req.body.moduleSummary ?? deriveModuleSummary(ctx, req.body.span.filePath);
    const docComment = req.body.docComment ?? lookupDocComment(ctx, req.body.span);

    const userCallers = req.body.callers;
    const userCallees = req.body.callees;
    const built = !userCallers && !userCallees ? buildContext(ctx, req.body.span) : null;

    const input: PromptInput = {
      span: req.body.span,
      callers: userCallers ?? built?.callers ?? [],
      callees: userCallees ?? built?.callees ?? [],
      ...(built?.references && built.references.length > 0
        ? { references: built.references }
        : {}),
      ...(built?.siblings && built.siblings.length > 0 ? { siblings: built.siblings } : {}),
      userQuestion: req.body.question,
      ...(moduleSummary ? { moduleSummary } : {}),
      ...(docComment ? { docComment } : {}),
    };
    try {
      const { chat } = await import("@dora/llm");
      const result = await chat(ctx.llm, input, citationOpts(ctx.repoPath));
      writeSse(reply, "token", { text: result.text });
      for (const c of result.citations) {
        writeSse(reply, "citation", {
          path: c.filePath,
          startLine: c.startLine,
          endLine: c.endLine,
        });
      }
      writeSse(reply, "postcheck", {
        status: result.status,
        ...(result.degradedReason ? { degradedReason: result.degradedReason } : {}),
        ...(result.failures
          ? {
              failures: result.failures.map((f) => ({
                reason: f.reason,
                path: f.citation.filePath,
                startLine: f.citation.startLine,
                endLine: f.citation.endLine,
              })),
            }
          : {}),
      });
      writeSse(reply, "done", {
        attempts: result.attempts,
        modelId: result.modelId,
        promptVersion: result.promptVersion,
        status: result.status,
        ...(result.degradedReason ? { degradedReason: result.degradedReason } : {}),
      });
    } catch (err) {
      writeSse(reply, "error", { message: (err as Error).message });
    } finally {
      reply.raw.end();
    }
  });
}
