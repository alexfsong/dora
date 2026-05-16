import type { FastifyInstance, FastifyReply } from "fastify";
import { narrate, type PromptInput, type SpanInput } from "@dora/llm";
import type { ServerContext } from "../types.js";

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
  app.post<{ Body: NarrationBody }>("/narration", async (req, reply) => {
    if (!req.body?.span || !req.body.stepOrSymbolId) {
      await reply.code(400).send({ error: "span + stepOrSymbolId required" });
      return;
    }
    setSseHeaders(reply);
    reply.hijack();

    const input: PromptInput = {
      span: req.body.span,
      callers: req.body.callers ?? [],
      callees: req.body.callees ?? [],
      ...(req.body.moduleSummary ? { moduleSummary: req.body.moduleSummary } : {}),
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

    const input: PromptInput = {
      span: req.body.span,
      callers: req.body.callers ?? [],
      callees: req.body.callees ?? [],
      userQuestion: req.body.question,
      ...(req.body.moduleSummary ? { moduleSummary: req.body.moduleSummary } : {}),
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
