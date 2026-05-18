import type { Command } from "commander";
import pc from "picocolors";
import open from "open";
import { resolve, dirname } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openCodeIndex } from "@dora/core";
import { createServer, createOutboundCounter, generateCsrfToken, withCounter } from "@dora/server";
import { loadConfig } from "../config.js";
import { buildProvider } from "../provider.js";

export interface ServeRunOptions {
  readonly cwd: string;
  readonly port?: number;
  readonly noOpen?: boolean;
  readonly indexPath?: string;
  readonly uiDir?: string;
  readonly stdout?: NodeJS.WritableStream;
  readonly openFn?: (url: string) => Promise<unknown>;
}

function resolveDefaultUiDir(): string | undefined {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, "../../ui/dist"), resolve(here, "../../../ui/dist")];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

export async function runServe(opts: ServeRunOptions): Promise<{
  url: string;
  close: () => Promise<void>;
}> {
  const out = opts.stdout ?? process.stdout;
  const { config } = loadConfig({ cwd: opts.cwd });
  const indexPath = resolve(opts.cwd, opts.indexPath ?? config.indexPath);
  if (!existsSync(indexPath)) {
    throw new Error(`no index at ${indexPath}. Run 'dora index ${opts.cwd}' first.`);
  }

  const idx = openCodeIndex({ path: indexPath });
  const provider = withCounter(buildProvider(config), createOutboundCounter());
  const counter = createOutboundCounter();

  const port = opts.port ?? config.server.port;
  const uiDir = opts.uiDir ?? resolveDefaultUiDir();
  const srv = await createServer({
    context: {
      db: idx.db,
      repoPath: opts.cwd,
      llm: provider,
      counter,
      version: "0.1.0",
      csrfToken: generateCsrfToken(),
    },
    host: config.server.host,
    port,
    ...(uiDir ? { uiDir } : {}),
  });
  const url = await srv.listen();
  out.write(`${pc.green("dora")} listening at ${pc.cyan(url)}\n`);
  out.write(`  provider: ${provider.id} (${provider.defaultModelId})\n`);
  out.write(`  index:    ${indexPath}\n`);
  out.write(`  ui:       ${uiDir ?? pc.yellow("not bundled (run `pnpm -F @dora/ui build`)")}\n`);

  const shouldOpen = !opts.noOpen && config.server.openBrowser && port !== 0;
  if (shouldOpen) {
    const opener = opts.openFn ?? open;
    await opener(url).catch(() => undefined);
  }

  return {
    url,
    close: async () => {
      await srv.close();
      idx.close();
    },
  };
}

export function registerServeCommand(program: Command): void {
  program
    .command("serve")
    .description("Start the local Dora server")
    .option("-p, --port <port>", "port (0 = random)", (v) => Number.parseInt(v, 10))
    .option("--no-open", "do not open browser on start")
    .option("--index <path>", "path to index.db")
    .option("--ui-dir <path>", "path to built UI bundle (defaults to packaged ui/dist)")
    .option("-C, --cwd <path>", "repo path", process.cwd())
    .action(
      async (opts: {
        port?: number;
        open?: boolean;
        index?: string;
        uiDir?: string;
        cwd: string;
      }) => {
        const handle = await runServe({
          cwd: resolve(opts.cwd),
          ...(opts.port !== undefined ? { port: opts.port } : {}),
          ...(opts.open === false ? { noOpen: true } : {}),
          ...(opts.index ? { indexPath: opts.index } : {}),
          ...(opts.uiDir ? { uiDir: opts.uiDir } : {}),
        });
        const shutdown = async (): Promise<void> => {
          await handle.close();
          process.exit(0);
        };
        process.on("SIGINT", () => void shutdown());
        process.on("SIGTERM", () => void shutdown());
        await new Promise(() => {});
      }
    );
}
