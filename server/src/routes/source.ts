import type { FastifyInstance } from "fastify";
import { readFile } from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import type { ServerContext } from "../types.js";

interface Query {
  path?: string;
  start?: string;
  end?: string;
  contextLines?: string;
}

const MAX_BYTES = 256 * 1024;
const MAX_LINES = 4000;

function withinRepo(repoPath: string, requested: string): string | null {
  const abs = isAbsolute(requested) ? requested : resolve(repoPath, requested);
  const rel = relative(repoPath, abs);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return abs;
}

export function registerSourceRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Querystring: Query }>("/source", async (req, reply) => {
    const path = req.query.path;
    if (!path) {
      await reply.code(400).send({ error: "path required" });
      return;
    }
    const abs = withinRepo(ctx.repoPath, path);
    if (!abs) {
      await reply.code(400).send({ error: "path-outside-repo" });
      return;
    }

    let buf: Buffer;
    try {
      buf = await readFile(abs);
    } catch (err) {
      await reply.code(404).send({ error: "not-found", detail: (err as Error).message });
      return;
    }
    if (buf.byteLength > MAX_BYTES) {
      await reply.code(413).send({ error: "file-too-large", bytes: buf.byteLength });
      return;
    }
    const lines = buf.toString("utf8").split("\n");
    if (lines.length > MAX_LINES) {
      await reply.code(413).send({ error: "too-many-lines", lines: lines.length });
      return;
    }

    const ctxLines = Math.max(
      0,
      Math.min(50, Number.parseInt(req.query.contextLines ?? "0", 10) || 0)
    );
    const startReq = Number.parseInt(req.query.start ?? "1", 10);
    const endReq = Number.parseInt(req.query.end ?? String(lines.length), 10);
    const start = Math.max(1, Math.min(lines.length, Number.isFinite(startReq) ? startReq : 1));
    const end = Math.max(start, Math.min(lines.length, Number.isFinite(endReq) ? endReq : start));
    const lo = Math.max(1, start - ctxLines);
    const hi = Math.min(lines.length, end + ctxLines);
    const slice = lines.slice(lo - 1, hi).join("\n");

    return {
      filePath: path,
      startLine: lo,
      endLine: hi,
      totalLines: lines.length,
      text: slice,
      highlight: { startLine: start, endLine: end },
    };
  });
}
