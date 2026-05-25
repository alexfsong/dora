import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Fixture } from "./types.js";

const LOAD_SENTINEL = "<load-from-file>";

export function loadFixtures(jsonlPath: string, repoPath: string): Fixture[] {
  const raw = readFileSync(jsonlPath, "utf8");
  const fixtures: Fixture[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const f = JSON.parse(t) as Fixture;
    if (f.span.text === LOAD_SENTINEL) {
      const abs = resolve(repoPath, f.span.filePath);
      const lines = readFileSync(abs, "utf8").split(/\r?\n/);
      const lo = Math.max(1, f.span.startLine);
      const hi = Math.min(lines.length, f.span.endLine);
      const text = lines.slice(lo - 1, hi).join("\n");
      fixtures.push({ ...f, span: { ...f.span, text } });
    } else {
      fixtures.push(f);
    }
  }
  return fixtures;
}
