import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

export function generateCsrfToken(): string {
  return randomBytes(32).toString("hex");
}

function loopbackOrigin(origin: string, port: number): boolean {
  try {
    const u = new URL(origin);
    if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost" && u.hostname !== "[::1]") {
      return false;
    }
    // If port is non-zero we enforce a match (CLI binds to a known port);
    // for random-port tests/dev we accept any loopback origin.
    if (port !== 0 && Number.parseInt(u.port, 10) !== port) return false;
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface SecurityOptions {
  readonly port: number;
  readonly csrfToken: string;
  readonly allowMissingOriginForSafeMethods?: boolean;
}

export function registerSecurity(app: FastifyInstance, opts: SecurityOptions): void {
  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.url === "/csrf" || req.url === "/status") return;

    const origin = req.headers.origin as string | undefined;
    const referer = req.headers.referer as string | undefined;
    const method = req.method.toUpperCase();
    const isSafe = SAFE_METHODS.has(method);

    if (!origin && !referer) {
      if (!isSafe || !opts.allowMissingOriginForSafeMethods) {
        await reply.code(403).send({ error: "missing-origin" });
        return;
      }
    } else {
      const candidate = origin ?? referer ?? "";
      if (!loopbackOrigin(candidate, opts.port)) {
        await reply.code(403).send({ error: "bad-origin" });
        return;
      }
    }

    if (!isSafe) {
      const token = req.headers["x-dora-csrf"] as string | undefined;
      if (!token || token !== opts.csrfToken) {
        await reply.code(403).send({ error: "bad-csrf" });
        return;
      }
    }
  });
}
