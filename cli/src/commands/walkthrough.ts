import type { Command } from "commander";
import pc from "picocolors";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import {
  openCodeIndex,
  generateWalkthrough,
  renderWalkthroughMarkdown,
  type WalkthroughKnobs,
} from "@dora/core";
import { loadConfig } from "../config.js";
import { resolveSymbol, SymbolNotFoundError } from "../symbol-resolve.js";

export interface WalkthroughRunOptions {
  readonly cwd: string;
  readonly query: string;
  readonly maxDepth?: number;
  readonly minImportance?: number;
  readonly pins?: ReadonlyArray<number>;
  readonly level?: "L1" | "L2" | "L3" | "L4";
  readonly format: "markdown" | "json";
  readonly includeSource: boolean;
  readonly indexPath?: string;
  readonly stdout?: NodeJS.WritableStream;
}

export async function runWalkthrough(opts: WalkthroughRunOptions): Promise<void> {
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

    const knobs: WalkthroughKnobs = {
      ...(opts.maxDepth !== undefined
        ? { maxDepth: opts.maxDepth }
        : { maxDepth: config.walkthrough.maxDepth }),
      ...(opts.minImportance !== undefined
        ? { minImportance: opts.minImportance }
        : { minImportance: config.walkthrough.minImportance }),
      ...(opts.pins && opts.pins.length > 0 ? { pins: opts.pins } : {}),
      ...(opts.level ? { level: opts.level } : {}),
    };
    const { walkthrough, unreachablePins } = generateWalkthrough(idx.db, resolved.id, { knobs });

    if (opts.format === "json") {
      out.write(JSON.stringify({ walkthrough, unreachablePins }, null, 2) + "\n");
      return;
    }

    const md = renderWalkthroughMarkdown(walkthrough, {
      title: `Walkthrough · ${resolved.fqName}`,
      repoRoot: opts.cwd,
      includeSource: opts.includeSource,
    });
    out.write(md);
    if (!md.endsWith("\n")) out.write("\n");
    if (unreachablePins.length > 0) {
      out.write(pc.yellow(`\nunreachable pins: ${unreachablePins.join(", ")}\n`));
    }
  } finally {
    idx.close();
  }
}

export function registerWalkthroughCommand(program: Command): void {
  program
    .command("walkthrough <symbol>")
    .description("Render a walkthrough for a symbol (id, fq name, or name)")
    .option("-d, --depth <n>", "max BFS depth", (v) => Number.parseInt(v, 10))
    .option("-m, --min-importance <n>", "prune nodes below this PageRank score", (v) =>
      Number.parseFloat(v)
    )
    .option("--pin <ids>", "comma-separated pinned target symbol ids", (v) =>
      v
        .split(",")
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((n) => Number.isFinite(n))
    )
    .option("--level <L1|L2|L3|L4>", "C4 zoom level", "L4")
    .option("--format <md|json>", "output format", "md")
    .option("--source", "include source quotes inline (markdown)", false)
    .option("--index <path>", "path to index.db")
    .option("-C, --cwd <path>", "repo path", process.cwd())
    .action(
      async (
        symbol: string,
        opts: {
          depth?: number;
          minImportance?: number;
          pin?: number[];
          level: string;
          format: string;
          source: boolean;
          index?: string;
          cwd: string;
        }
      ) => {
        const fmt = opts.format === "json" ? "json" : "markdown";
        const level: "L1" | "L2" | "L3" | "L4" | undefined =
          opts.level === "L1" || opts.level === "L2" || opts.level === "L3" || opts.level === "L4"
            ? opts.level
            : undefined;
        await runWalkthrough({
          cwd: resolve(opts.cwd),
          query: symbol,
          ...(opts.depth !== undefined ? { maxDepth: opts.depth } : {}),
          ...(opts.minImportance !== undefined ? { minImportance: opts.minImportance } : {}),
          ...(opts.pin ? { pins: opts.pin } : {}),
          ...(level ? { level } : {}),
          format: fmt,
          includeSource: opts.source,
          ...(opts.index ? { indexPath: opts.index } : {}),
        });
      }
    );
}
