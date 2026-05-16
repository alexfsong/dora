import type { Command } from "commander";
import pc from "picocolors";
import { createInterface } from "node:readline/promises";
import { resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openCodeIndex, stepId } from "@dora/core";
import {
  narrate,
  withPrivacyPreview,
  type PreviewPayload,
  type PrivacyPrefs,
  PrivacyDeniedError,
  type PromptInput,
} from "@dora/llm";
import { loadConfig } from "../config.js";
import { buildProvider } from "../provider.js";
import { resolveSymbol, SymbolNotFoundError } from "../symbol-resolve.js";
import { loadSpan, loadNeighbors } from "../span.js";

export interface ExplainRunOptions {
  readonly cwd: string;
  readonly query: string;
  readonly indexPath?: string;
  readonly autoApprove?: boolean;
  readonly stdout?: NodeJS.WritableStream;
  readonly stdin?: NodeJS.ReadableStream;
}

function filePrefs(cwd: string): PrivacyPrefs {
  const dir = join(cwd, ".dora");
  const file = join(dir, "privacy.json");
  let cached: boolean | undefined;
  function read(): boolean {
    if (cached !== undefined) return cached;
    if (!existsSync(file)) return (cached = false);
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as { suppressed?: boolean };
      cached = parsed.suppressed === true;
    } catch {
      cached = false;
    }
    return cached;
  }
  return {
    isSuppressed: () => read(),
    setSuppressed: (v: boolean) => {
      cached = v;
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      writeFileSync(file, JSON.stringify({ suppressed: v }) + "\n");
    },
  };
}

async function confirmPrompt(
  payload: PreviewPayload,
  out: NodeJS.WritableStream,
  stdin: NodeJS.ReadableStream,
  prefs: PrivacyPrefs
): Promise<boolean> {
  out.write(pc.yellow("\nPrivacy preview\n"));
  out.write(`  provider:  ${payload.providerId}\n`);
  out.write(`  model:     ${payload.modelId}\n`);
  out.write(`  payload:   ~${payload.approxBytes} bytes\n`);
  out.write(pc.dim("  --- user prompt (first 400 chars) ---\n"));
  out.write(payload.user.slice(0, 400) + (payload.user.length > 400 ? "…" : "") + "\n");
  const rl = createInterface({ input: stdin, output: out });
  const answer = (await rl.question(pc.cyan("Send? [y/N/always] "))).trim().toLowerCase();
  rl.close();
  if (answer === "always") {
    prefs.setSuppressed?.(true);
    return true;
  }
  return answer === "y" || answer === "yes";
}

export async function runExplain(opts: ExplainRunOptions): Promise<void> {
  const out = opts.stdout ?? process.stdout;
  const stdin = opts.stdin ?? process.stdin;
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

    const prefs = filePrefs(opts.cwd);
    const provider = withPrivacyPreview(buildProvider(config), {
      confirm: opts.autoApprove
        ? async () => true
        : (payload) => confirmPrompt(payload, out, stdin, prefs),
      prefs,
    });

    const promptInput: PromptInput = { span, callers, callees };
    const cacheId = stepId(resolved.id, [resolved.id]);

    out.write(pc.dim(`Explaining ${resolved.fqName} (${resolved.path}:${resolved.startLine})…\n`));
    let result;
    try {
      result = await narrate(provider, promptInput, {
        cache: { db: idx.db, stepOrSymbolId: cacheId },
      });
    } catch (err) {
      if (err instanceof PrivacyDeniedError) {
        out.write(pc.red("aborted: payload not sent\n"));
        process.exitCode = 1;
        return;
      }
      throw err;
    }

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
    .option("--yes", "skip privacy preview (assume consent)", false)
    .option("-C, --cwd <path>", "repo path", process.cwd())
    .action(
      async (
        symbol: string,
        opts: { index?: string; yes: boolean; cwd: string }
      ) => {
        await runExplain({
          cwd: resolve(opts.cwd),
          query: symbol,
          ...(opts.index ? { indexPath: opts.index } : {}),
          autoApprove: opts.yes,
        });
      }
    );
}
