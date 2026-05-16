import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";

export type ProviderId = "claude-cli" | "ollama";

export interface DoraConfig {
  provider: ProviderId;
  modelId?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  claudeBin?: string;
  embedModel: "jina-base-code" | "nomic-embed-text";
  embedModelPath?: string;
  indexPath: string;
  server: {
    host: string;
    port: number;
    openBrowser: boolean;
  };
  walkthrough: {
    maxDepth: number;
    minImportance: number;
  };
  privacy: {
    rememberConsent: boolean;
  };
}

export const DEFAULT_CONFIG: DoraConfig = {
  provider: "claude-cli",
  embedModel: "jina-base-code",
  indexPath: ".dora/index.db",
  server: { host: "127.0.0.1", port: 0, openBrowser: true },
  walkthrough: { maxDepth: 8, minImportance: 0 },
  privacy: { rememberConsent: false },
};

export interface ConfigSource {
  readonly path: string;
  readonly exists: boolean;
}

export interface LoadResult {
  readonly config: DoraConfig;
  readonly sources: ReadonlyArray<ConfigSource>;
}

function readYaml(path: string): Partial<DoraConfig> {
  const raw = readFileSync(path, "utf8");
  const parsed = parseYaml(raw);
  if (parsed === null || parsed === undefined) return {};
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`config at ${path}: expected object at root`);
  }
  return parsed as Partial<DoraConfig>;
}

function mergeServer(
  base: DoraConfig["server"],
  override: Partial<DoraConfig["server"]> | undefined
): DoraConfig["server"] {
  if (!override) return base;
  return { ...base, ...override };
}

function mergeWalkthrough(
  base: DoraConfig["walkthrough"],
  override: Partial<DoraConfig["walkthrough"]> | undefined
): DoraConfig["walkthrough"] {
  if (!override) return base;
  return { ...base, ...override };
}

function mergePrivacy(
  base: DoraConfig["privacy"],
  override: Partial<DoraConfig["privacy"]> | undefined
): DoraConfig["privacy"] {
  if (!override) return base;
  return { ...base, ...override };
}

function merge(base: DoraConfig, ov: Partial<DoraConfig>): DoraConfig {
  return {
    ...base,
    ...ov,
    server: mergeServer(base.server, ov.server),
    walkthrough: mergeWalkthrough(base.walkthrough, ov.walkthrough),
    privacy: mergePrivacy(base.privacy, ov.privacy),
  };
}

export interface LoadOptions {
  readonly cwd: string;
  readonly homeOverride?: string;
}

export function configSearchPaths(opts: LoadOptions): ConfigSource[] {
  const home = opts.homeOverride ?? homedir();
  const userCfg = join(home, ".config", "dora", "config.yaml");
  const repoCfg = resolve(opts.cwd, ".dora", "config.yaml");
  return [
    { path: userCfg, exists: existsSync(userCfg) },
    { path: repoCfg, exists: existsSync(repoCfg) },
  ];
}

export function loadConfig(opts: LoadOptions): LoadResult {
  const sources = configSearchPaths(opts);
  let cfg: DoraConfig = { ...DEFAULT_CONFIG };
  for (const src of sources) {
    if (!src.exists) continue;
    cfg = merge(cfg, readYaml(src.path));
  }
  return { config: cfg, sources };
}

export function applyCliOverrides(cfg: DoraConfig, ov: Partial<DoraConfig>): DoraConfig {
  return merge(cfg, ov);
}
