import { spawnSync } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve, join, relative, sep } from "node:path";
import ignore, { type Ignore } from "ignore";

export interface DiscoveryResult {
  readonly root: string;
  readonly hasGit: boolean;
  readonly files: readonly string[];
}

export interface DiscoveryOptions {
  readonly root: string;
  readonly extraIgnoreFiles?: readonly string[];
}

const DEFAULT_DEFAULTS = [".git/", "node_modules/", ".dora/"];

export function findGitRoot(path: string): string | null {
  const r = spawnSync("git", ["-C", path, "rev-parse", "--show-toplevel"], {
    encoding: "utf8",
  });
  if (r.status !== 0) return null;
  return r.stdout.trim() || null;
}

async function readIfExists(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

async function buildIgnore(root: string, extra: readonly string[]): Promise<Ignore> {
  const ig = ignore().add(DEFAULT_DEFAULTS);
  const gi = await readIfExists(join(root, ".gitignore"));
  if (gi) ig.add(gi);
  const di = await readIfExists(join(root, ".doraignore"));
  if (di) ig.add(di);
  for (const f of extra) {
    const text = await readIfExists(f);
    if (text) ig.add(text);
  }
  return ig;
}

async function walk(root: string, ig: Ignore): Promise<string[]> {
  const out: string[] = [];
  async function visit(absDir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const abs = join(absDir, e.name);
      const rel = relative(root, abs).split(sep).join("/");
      const probe = e.isDirectory() ? `${rel}/` : rel;
      if (ig.ignores(probe)) continue;
      if (e.isDirectory()) {
        await visit(abs);
      } else if (e.isFile()) {
        out.push(rel);
      }
    }
  }
  await visit(root);
  return out.sort();
}

export async function discoverRepo(opts: DiscoveryOptions): Promise<DiscoveryResult> {
  const root = resolve(opts.root);
  const st = await stat(root);
  if (!st.isDirectory()) {
    throw new Error(`discoverRepo: not a directory: ${root}`);
  }
  const gitRoot = findGitRoot(root);
  const hasGit = gitRoot !== null && existsSync(join(gitRoot, ".git"));
  const ig = await buildIgnore(root, opts.extraIgnoreFiles ?? []);
  const files = await walk(root, ig);
  return { root, hasGit, files };
}
