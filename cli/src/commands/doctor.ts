import type { Command } from "commander";
import pc from "picocolors";
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SERVERS, defaultCacheDir, type LspLanguage } from "@dora/lsp";
import { EMBED_MODELS, type EmbedModelId } from "@dora/llm";
import { loadConfig } from "../config.js";

interface CheckResult {
  readonly language: LspLanguage;
  readonly status: "path" | "cache" | "missing";
  readonly path?: string;
  readonly install: string;
}

function which(bin: string): string | null {
  const r = spawnSync("which", [bin], { encoding: "utf8" });
  if (r.status !== 0) return null;
  const out = r.stdout.trim();
  return out.length > 0 ? out : null;
}

function installHint(lang: LspLanguage): string {
  const spec = SERVERS[lang];
  if (spec.install.kind === "npm") return `auto-install via npm: ${spec.install.pkg}`;
  return `manual install required: go install ${spec.install.module}`;
}

function checkLsp(lang: LspLanguage): CheckResult {
  const spec = SERVERS[lang];
  for (const candidate of spec.binCandidates) {
    const found = which(candidate);
    if (found) return { language: lang, status: "path", path: found, install: installHint(lang) };
  }
  if (spec.install.kind === "npm") {
    const cached = join(defaultCacheDir(), "node_modules", ".bin", spec.install.bin);
    if (existsSync(cached))
      return { language: lang, status: "cache", path: cached, install: installHint(lang) };
  }
  return { language: lang, status: "missing", install: installHint(lang) };
}

export function runDoctor(out: NodeJS.WritableStream = process.stdout): void {
  out.write(`${pc.bold("dora doctor")}\n\n`);
  out.write(`${pc.dim("LSP servers")} (auto-resolve when first used):\n`);
  const langs: LspLanguage[] = ["python", "typescript", "go"];
  for (const lang of langs) {
    const r = checkLsp(lang);
    const tag =
      r.status === "path"
        ? pc.green("✓ in PATH")
        : r.status === "cache"
          ? pc.cyan("✓ cached")
          : pc.yellow("× not found");
    out.write(`  ${lang.padEnd(12)} ${tag}`);
    if (r.path) out.write(` ${pc.dim(r.path)}`);
    if (r.status === "missing") out.write(`\n    ${pc.dim(r.install)}`);
    out.write("\n");
  }
  out.write(`\n${pc.dim("LLM providers")}:\n`);
  const claude = which("claude");
  out.write(
    `  claude-cli   ${
      claude ? pc.green("✓ found") + " " + pc.dim(claude) : pc.yellow("× not found")
    }\n`
  );
  out.write(
    `  ollama       ${pc.dim("HTTP " + (process.env["OLLAMA_BASE_URL"] ?? "http://localhost:11434"))}\n`
  );

  out.write(`\n${pc.dim("Embedding model")}:\n`);
  const { config } = loadConfig({ cwd: process.cwd() });
  const modelId = config.embedModel as EmbedModelId;
  const spec = EMBED_MODELS[modelId];
  const override = config.embedModelPath;
  const dest = override ?? join(homedir(), ".dora", "models", modelId, spec.fileName);
  const present = existsSync(dest);
  const size = present ? statSync(dest).size : 0;
  const tag = present
    ? pc.green("✓ present")
    : pc.yellow(`× missing (~${Math.round(spec.approxBytes / 1e6)} MB on first use)`);
  out.write(`  ${modelId.padEnd(20)} ${tag} ${pc.dim(dest)}`);
  if (present) out.write(` ${pc.dim(`(${(size / 1e6).toFixed(1)} MB)`)}`);
  out.write("\n");
}

export function registerDoctorCommand(program: Command): void {
  program
    .command("doctor")
    .description("Check LSP servers and LLM providers are reachable")
    .action(() => {
      runDoctor();
    });
}
