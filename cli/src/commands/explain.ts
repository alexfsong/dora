import type { Command } from "commander";
import pc from "picocolors";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { openCodeIndex, stepId } from "@dora/core";
import { narrate, type PromptInput } from "@dora/llm";
import { loadConfig } from "../config.js";
import { buildProvider } from "../provider.js";
import { resolveSymbol, SymbolNotFoundError } from "../symbol-resolve.js";
import { loadSpan, loadNeighbors } from "../span.js";

export interface ExplainRunOptions {
  readonly cwd: string;
  readonly query: string;
  readonly indexPath?: string;
  readonly stdout?: NodeJS.WritableStream;
}

export async function runExplain(opts: ExplainRunOptions): Promise<void> {
  const out = opts.stdout ?? process.stdout;
  const { config } = loadConfig({ cwd: opts.cwd });
  const indexPath = resolve(opts.cwd, opts.indexPath ?? config.indexPath);
  if (!existsSync(indexPath)) {
    throw new Error(`no index at ${indexPath}. Run 'dora index' first.`);
  }
  const idx = openCodeIndex({ path: indexPath });
  try {
    let resolved;
    try {
      resolved = resolveSymbol(idx.db, opts.query);
    } catch (err) {
      if (err instanceof SymbolNotFoundError) {
        out.write(pc.red(err.message) + "\n");
        for (const c of err.candidates) {
          out.write(`  ${c.id}  ${pc.cyan(c.fqName)}  ${pc.dim(`${c.path}:${c.startLine}`)}\n`);
        }
        process.exitCode = 1;
        return;
      }
      throw err;
    }

    const span = loadSpan(idx.db, resolved.id, opts.cwd);
    if (!span) throw new Error(`could not load span for symbol ${resolved.id}`);
    const { callers, callees } = loadNeighbors(idx.db, resolved.id);

    const promptInput: PromptInput = { span, callers, callees };
    const cacheId = stepId(resolved.id, [resolved.id]);

    out.write(pc.dim(`Explaining ${resolved.fqName} (${resolved.path}:${resolved.startLine})…\n`));
    const result = await narrate(buildProvider(config), promptInput, {
      cache: { db: idx.db, stepOrSymbolId: cacheId },
    });

    out.write("\n" + result.text + "\n");
    const tag = result.status === "verified" ? pc.green("verified") : pc.yellow("degraded");
    out.write(pc.dim(`\n[${tag}] model=${result.modelId} attempts=${result.attempts}`));
    if (result.degradedReason) out.write(pc.dim(` reason=${result.degradedReason}`));
    out.write("\n");
  } finally {
    idx.close();
  }
}

export function registerExplainCommand(program: Command): void {
  program
    .command("explain <symbol>")
    .description("Narrate a symbol or step with the configured LLM")
    .option("--index <path>", "path to index.db")
    .option("-C, --cwd <path>", "repo path", process.cwd())
    .action(async (symbol: string, opts: { index?: string; cwd: string }) => {
      await runExplain({
        cwd: resolve(opts.cwd),
        query: symbol,
        ...(opts.index ? { indexPath: opts.index } : {}),
      });
    });
}
