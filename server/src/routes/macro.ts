import type { FastifyInstance } from "fastify";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerContext } from "../types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
// repo root: server/dist/routes -> ../../.. = repo root containing scripts/
const REPO_ROOT = resolve(__dirname, "..", "..", "..");
const SCRIPT_PATH = resolve(REPO_ROOT, "scripts", "spike-hybrid.mjs");

interface MacroMember {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  pr: number;
}

interface MacroSubsystem {
  name: string;
  role: string;
  purpose: string;
  rationale: string;
  source: string;
  topicProfile: string[];
  memberIds: number[];
  members: MacroMember[];
}

interface MacroFold {
  from: string;
  into: string;
  n: number;
  overlap: number;
}

interface MacroResponse {
  generatedAt: number;
  repoPath: string;
  totals: {
    symbols: number;
    callEdges: number;
    sampled: number;
    llmPlaced: number;
    fallbackPlaced: number;
    hallucinated: number;
    proposed: number;
  };
  subsystems: MacroSubsystem[];
  folds: MacroFold[];
  crossSub: {
    crossEdges: number;
    totalSubEdges: number;
    topBridges: { pair: string; edges: number }[];
  };
  runtimeMs: number;
  cached?: boolean;
}

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function registerMacroRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Querystring: { refresh?: string } }>("/macro", async (req, reply) => {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const cachePath = resolve(ctx.repoPath, ".dora", "macro.json");

    if (!refresh && existsSync(cachePath)) {
      const age = Date.now() - statSync(cachePath).mtimeMs;
      if (age < MAX_AGE_MS) {
        const cached = JSON.parse(readFileSync(cachePath, "utf8")) as MacroResponse;
        cached.cached = true;
        return cached;
      }
    }

    if (!existsSync(SCRIPT_PATH)) {
      reply.code(500);
      return { error: `macro script missing: ${SCRIPT_PATH}` };
    }

    try {
      await runHybridScript(ctx.repoPath, cachePath);
    } catch (err) {
      reply.code(500);
      return { error: String((err as Error).message ?? err) };
    }

    const payload = JSON.parse(readFileSync(cachePath, "utf8")) as MacroResponse;
    payload.cached = false;
    return payload;
  });
}

function runHybridScript(repoPath: string, outPath: string): Promise<void> {
  return new Promise((resolveProm, rejectProm) => {
    const proc = spawn(
      process.execPath,
      [SCRIPT_PATH, repoPath, "--json", `--out=${outPath}`],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    proc.stderr.on("data", (b) => { stderr += b.toString(); });
    proc.on("error", rejectProm);
    proc.on("close", (code) => {
      if (code === 0) resolveProm();
      else rejectProm(new Error(`spike-hybrid exit ${code}: ${stderr.slice(-500)}`));
    });
  });
}
