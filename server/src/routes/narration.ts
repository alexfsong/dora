import type { FastifyInstance, FastifyReply } from "fastify";
import { existsSync, readFileSync } from "node:fs";
import { resolve, basename } from "node:path";
import {
  narrate,
  hashContent,
  clearNarrationCache,
  type PromptInput,
  type SpanInput,
} from "@dora/llm";
import type { ServerContext } from "../types.js";

interface CachedMacroMember { id: number; filePath: string }
interface CachedMacroSub { name: string; role: string; purpose: string; members: CachedMacroMember[] }
interface CachedMacro { subsystems: CachedMacroSub[] }
interface CachedIdentity { name: string; description: string | null }

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, "utf8")) as T; } catch { return null; }
}

function deriveModuleSummary(ctx: ServerContext, filePath: string): string | undefined {
  const macro = readJson<CachedMacro>(resolve(ctx.repoPath, ".dora", "macro.json"));
  const ident = readJson<CachedIdentity>(resolve(ctx.repoPath, ".dora", "repo-identity.json"));
  if (!macro && !ident) return undefined;

  let subPart = "";
  if (macro) {
    let best: { sub: CachedMacroSub; n: number } | null = null;
    for (const sub of macro.subsystems) {
      const n = sub.members.filter((m) => m.filePath === filePath).length;
      if (n > 0 && (!best || n > best.n)) best = { sub, n };
    }
    if (best) {
      const purpose = best.sub.purpose ? ` — ${best.sub.purpose}` : "";
      subPart = ` Subsystem: ${best.sub.name} (${best.sub.role})${purpose}.`;
    }
  }
  let repoPart = "";
  if (ident) {
    const desc = ident.description ? ` — ${ident.description.slice(0, 240)}` : "";
    repoPart = `Repo: ${ident.name}${desc}.`;
  }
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
}

interface ChatBody extends NarrationBody {
  question?: string;
}

function writeSse(reply: FastifyReply, event: string, data: unknown): void {
  reply.raw.write(`event: ${event}\n`);
  reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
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
    const input: PromptInput = {
      span: req.body.span,
      callers: req.body.callers ?? [],
      callees: req.body.callees ?? [],
      ...(moduleSummary ? { moduleSummary } : {}),
    };
    try {
      const result = await narrate(ctx.llm, input, {
        cache: { db: ctx.db, stepOrSymbolId: req.body.stepOrSymbolId },
      });
      // No mid-stream tokens yet (provider.complete is non-streaming for ClaudeCli + Ollama).
      // Emit the full text as a single token event so the client SSE shape is stable.
      writeSse(reply, "token", { text: result.text });
      for (const c of result.citations) {
        writeSse(reply, "citation", {
          path: c.filePath,
          startLine: c.startLine,
          endLine: c.endLine,
        });
      }
      writeSse(reply, "postcheck", { status: result.status });
      writeSse(reply, "done", {
        attempts: result.attempts,
        modelId: result.modelId,
        promptVersion: result.promptVersion,
        status: result.status,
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
    const input: PromptInput = {
      span: req.body.span,
      callers: req.body.callers ?? [],
      callees: req.body.callees ?? [],
      userQuestion: req.body.question,
      ...(moduleSummary ? { moduleSummary } : {}),
    };
    try {
      const { chat } = await import("@dora/llm");
      const result = await chat(ctx.llm, input);
      writeSse(reply, "token", { text: result.text });
      for (const c of result.citations) {
        writeSse(reply, "citation", {
          path: c.filePath,
          startLine: c.startLine,
          endLine: c.endLine,
        });
      }
      writeSse(reply, "postcheck", { status: result.status });
      writeSse(reply, "done", {
        attempts: result.attempts,
        modelId: result.modelId,
        promptVersion: result.promptVersion,
        status: result.status,
      });
    } catch (err) {
      writeSse(reply, "error", { message: (err as Error).message });
    } finally {
      reply.raw.end();
    }
  });
}
