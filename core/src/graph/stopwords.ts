import type { NodeId } from "./types.js";

export const DEFAULT_STOPWORDS: ReadonlySet<string> = new Set([
  "main",
  "init",
  "__init__",
  "run",
  "test",
  "tests",
  "setup",
  "teardown",
  "helper",
  "helpers",
  "util",
  "utils",
  "tmp",
  "noop",
  "todo",
  "fixme",
  "index",
]);

export interface StopwordOptions {
  readonly stopwords?: ReadonlySet<string>;
  readonly downWeight?: number;
}

export function stopwordRestartWeights(
  symbolNames: ReadonlyMap<NodeId, string>,
  opts: StopwordOptions = {}
): Map<NodeId, number> {
  const stopwords = opts.stopwords ?? DEFAULT_STOPWORDS;
  const down = opts.downWeight ?? 0.05;
  const out = new Map<NodeId, number>();
  for (const [id, name] of symbolNames) {
    const lower = name.toLowerCase();
    out.set(id, stopwords.has(lower) ? down : 1);
  }
  return out;
}
