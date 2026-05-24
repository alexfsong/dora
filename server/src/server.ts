import Fastify, { type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { registerSecurity } from "./security.js";
import { registerStatusRoutes } from "./routes/status.js";
import { registerIndexRoutes } from "./routes/index-summary.js";
import { registerGraphRoutes } from "./routes/graph.js";
import { registerWalkthroughRoutes } from "./routes/walkthrough.js";
import { registerNarrationRoutes } from "./routes/narration.js";
import { registerSourceRoutes } from "./routes/source.js";
import { registerOverviewRoutes } from "./routes/overview.js";
import { registerSearchRoutes } from "./routes/search.js";
import { registerSymbolCardRoutes } from "./routes/symbol-card.js";
import { registerMacroRoutes } from "./routes/macro.js";
import { registerRepoIdentityRoutes } from "./routes/repo-identity.js";
import { registerSubsystemGraphRoutes } from "./routes/subsystem-graph.js";
import type { ServerOptions, ServerContext } from "./types.js";

export interface CreatedServer {
  readonly app: FastifyInstance;
  readonly host: string;
  readonly port: number;
  readonly context: ServerContext;
  listen(): Promise<string>;
  close(): Promise<void>;
}

export async function createServer(opts: ServerOptions): Promise<CreatedServer> {
  const app = Fastify({ logger: opts.logger ?? false });
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 0;

  let actualPort = port;
  // Random-port mode (port === 0) accepts any loopback origin; CLI-mode (fixed port)
  // pins the origin port. security.ts honors port=0 as "skip port check".
  registerSecurity(app, {
    port,
    csrfToken: opts.context.csrfToken,
    allowMissingOriginForSafeMethods: true,
  });

  registerStatusRoutes(app, opts.context);
  registerIndexRoutes(app, opts.context);
  registerGraphRoutes(app, opts.context);
  registerWalkthroughRoutes(app, opts.context);
  registerNarrationRoutes(app, opts.context);
  registerSourceRoutes(app, opts.context);
  registerOverviewRoutes(app, opts.context);
  registerSearchRoutes(app, opts.context);
  registerSymbolCardRoutes(app, opts.context);
  registerMacroRoutes(app, opts.context);
  registerRepoIdentityRoutes(app, opts.context);
  registerSubsystemGraphRoutes(app, opts.context);

  if (opts.uiDir && existsSync(opts.uiDir)) {
    await app.register(fastifyStatic, { root: opts.uiDir, prefix: "/" });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.method === "GET" && !req.url.includes(".")) {
        return reply.sendFile("index.html");
      }
      await reply.code(404).send({ error: "not-found" });
    });
  }

  return {
    app,
    host,
    get port() {
      return actualPort;
    },
    context: opts.context,
    async listen() {
      const url = await app.listen({ host, port });
      const address = app.server.address();
      if (address && typeof address === "object") {
        actualPort = address.port;
      }
      return url;
    },
    async close() {
      await app.close();
    },
  };
}
