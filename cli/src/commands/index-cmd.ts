import type { Command } from "commander";
import pc from "picocolors";
import { resolve, dirname } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { openCodeIndex } from "@dora/core";
import { resolveEmbedModel, type ConsentCallback, type EmbedModelId } from "@dora/llm";
import { loadConfig } from "../config.js";
import { ingestRepo, type IngestProgress } from "../ingest/index.js";

export interface IndexRunOptions {
  readonly cwd: string;
  readonly path: string;
  readonly indexPath?: string;
  readonly quiet?: boolean;
  readonly maxFiles?: number;
  readonly stdout?: NodeJS.WritableStream;
  readonly embedModelPath?: string;
  readonly noEmbed?: boolean;
  readonly consent?: ConsentCallback;
}

function ttyConsent(out: NodeJS.WritableStream): ConsentCallback {
  return async (req) => {
    const mb = (req.approxBytes / 1e6).toFixed(0);
    out.write(
      `\n${pc.bold("first-run embedding model download")}\n` +
        `  model:       ${req.modelId}\n` +
        `  size:        ~${mb} MB\n` +
        `  source:      ${req.url}\n` +
        `  destination: ${req.destination}\n`
    );
    if (!process.stdin.isTTY) {
      out.write(pc.yellow("non-interactive: pass --embed-model-path to skip download\n"));
      return false;
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ans = await new Promise<string>((resolveP) =>
      rl.question("download now? [y/N] ", resolveP)
    );
    rl.close();
    return /^y(es)?$/i.test(ans.trim());
  };
}

function makeReporter(out: NodeJS.WritableStream, quiet: boolean): (e: IngestProgress) => void {
  if (quiet) return () => {};
  let lastTotal = 0;
  return (e: IngestProgress) => {
    if (e.type === "discovered") {
      lastTotal = e.count;
      out.write(`${pc.dim("→")} discovered ${pc.cyan(String(e.count))} files\n`);
    } else if (e.type === "parsed") {
      const pct = Math.round((e.index / Math.max(1, lastTotal)) * 100);
      out.write(
        `\r${pc.dim("→")} parsing ${pc.cyan(`${e.index}/${e.total}`)} (${pct}%) ${pc.dim(e.path)}`
      );
      if (e.index === e.total) out.write("\n");
    } else if (e.type === "scored") {
      out.write(`${pc.dim("→")} scoring: ${e.phase}\n`);
    }
  };
}

export async function runIndex(opts: IndexRunOptions): Promise<{
  fileCount: number;
  symbolCount: number;
  edgeCount: number;
  entryPointCount: number;
  unparsable: ReadonlyArray<string>;
  runId: string;
}> {
  const out = opts.stdout ?? process.stdout;
  const repoPath = resolve(opts.cwd, opts.path);
  const { config } = loadConfig({ cwd: repoPath });
  const indexPath = resolve(repoPath, opts.indexPath ?? config.indexPath);
  const indexDir = dirname(indexPath);
  if (!existsSync(indexDir)) mkdirSync(indexDir, { recursive: true });

  const idx = openCodeIndex({ path: indexPath });
  try {
    if (!opts.quiet) {
      out.write(`${pc.bold("dora index")} ${pc.dim(repoPath)}\n`);
      out.write(`${pc.dim("→")} writing to ${pc.dim(indexPath)}\n`);
    }

    if (!opts.noEmbed) {
      const overridePath = opts.embedModelPath ?? config.embedModelPath;
      const consent = opts.consent ?? ttyConsent(out);
      const res = await resolveEmbedModel({
        modelId: config.embedModel as EmbedModelId,
        ...(overridePath !== undefined ? { overridePath } : {}),
        consent,
        onProgress: (p) => {
          if (opts.quiet) return;
          const total = p.totalBytes ? ` / ${(p.totalBytes / 1e6).toFixed(1)} MB` : "";
          out.write(
            `\r${pc.dim("→")} embed model ${(p.receivedBytes / 1e6).toFixed(1)} MB${total}`
          );
        },
      });
      if (!opts.quiet) {
        if (res.source === "downloaded") out.write("\n");
        out.write(`${pc.dim("→")} embed model: ${res.source} ${pc.dim(res.path)}\n`);
      }
    }

    const report = await ingestRepo({
      root: repoPath,
      db: idx.db,
      onProgress: makeReporter(out, opts.quiet ?? false),
      ...(opts.maxFiles !== undefined ? { maxFiles: opts.maxFiles } : {}),
    });
    if (!opts.quiet) {
      out.write(
        `\n${pc.green("✓")} indexed ` +
          `${pc.cyan(String(report.fileCount))} files, ` +
          `${pc.cyan(String(report.symbolCount))} symbols, ` +
          `${pc.cyan(String(report.edgeCount))} edges, ` +
          `${pc.cyan(String(report.entryPointCount))} entry points\n`
      );
      if (report.unparsable.length > 0) {
        out.write(
          pc.yellow(`  ${report.unparsable.length} unparsable files (see ingestion_reports)\n`)
        );
      }
      out.write(pc.dim(`  run id: ${report.runId}\n`));
    }
    return report;
  } finally {
    idx.close();
  }
}

export function registerIndexCommand(program: Command): void {
  program
    .command("index [path]")
    .description("Build the code index for a repository")
    .option("--index <path>", "where to write index.db")
    .option("--max-files <n>", "limit number of files (for testing)", (v) => Number.parseInt(v, 10))
    .option("--quiet", "suppress progress output", false)
    .option("--embed-model-path <path>", "use an existing embed model file instead of downloading")
    .option("--no-embed", "skip embedding-model preparation (graph index only)")
    .option("-C, --cwd <path>", "current working directory", process.cwd())
    .action(
      async (
        path: string | undefined,
        opts: {
          index?: string;
          maxFiles?: number;
          quiet: boolean;
          cwd: string;
          embedModelPath?: string;
          embed: boolean;
        }
      ) => {
        await runIndex({
          cwd: resolve(opts.cwd),
          path: path ?? ".",
          ...(opts.index ? { indexPath: opts.index } : {}),
          ...(opts.maxFiles !== undefined ? { maxFiles: opts.maxFiles } : {}),
          quiet: opts.quiet,
          ...(opts.embedModelPath ? { embedModelPath: opts.embedModelPath } : {}),
          ...(opts.embed === false ? { noEmbed: true } : {}),
        });
      }
    );
}
