import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { SERVERS } from "./registry.js";
import type { LspLanguage } from "./types.js";
import { LspError } from "./types.js";

export interface InstallOptions {
  readonly cacheDir?: string;
}

export function defaultCacheDir(): string {
  return join(homedir(), ".dora", "lsp");
}

function which(bin: string): string | null {
  const r = spawnSync("which", [bin], { encoding: "utf8" });
  if (r.status === 0) {
    const out = r.stdout.trim();
    return out.length > 0 ? out : null;
  }
  return null;
}

function cachedNpmBinPath(cacheDir: string, bin: string): string {
  return join(cacheDir, "node_modules", ".bin", bin);
}

export interface ResolvedBinary {
  readonly path: string;
  readonly source: "path" | "cache";
}

export async function resolveBinary(
  language: LspLanguage,
  opts: InstallOptions = {}
): Promise<ResolvedBinary> {
  const spec = SERVERS[language];
  for (const candidate of spec.binCandidates) {
    const p = which(candidate);
    if (p) return { path: p, source: "path" };
  }
  const cacheDir = opts.cacheDir ?? defaultCacheDir();
  if (spec.install.kind === "npm") {
    const cached = cachedNpmBinPath(cacheDir, spec.install.bin);
    if (existsSync(cached)) return { path: cached, source: "cache" };
    await npmInstall(cacheDir, spec.install.pkg);
    if (!existsSync(cached)) {
      throw new LspError(
        "INSTALL_FAILED",
        `npm install ${spec.install.pkg} did not produce ${cached}`
      );
    }
    return { path: cached, source: "cache" };
  }
  throw new LspError(
    "BINARY_NOT_FOUND",
    `gopls not found in PATH. Install with: go install ${spec.install.module}`
  );
}

async function npmInstall(cacheDir: string, pkg: string): Promise<void> {
  await mkdir(cacheDir, { recursive: true });
  const pkgJson = join(cacheDir, "package.json");
  if (!existsSync(pkgJson)) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(pkgJson, JSON.stringify({ name: "dora-lsp-cache", private: true }, null, 2));
  }
  const npmBin = which("npm");
  if (!npmBin) throw new LspError("INSTALL_FAILED", "npm not found in PATH");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(npmBin, ["install", "--silent", "--no-audit", "--no-fund", pkg], {
      cwd: cacheDir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (b) => (stderr += String(b)));
    child.on("error", (e) => reject(new LspError("INSTALL_FAILED", e.message, e)));
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new LspError("INSTALL_FAILED", `npm install ${pkg} exited ${code}: ${stderr}`));
    });
  });
}
