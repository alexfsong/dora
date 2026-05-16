import { readFileSync } from "node:fs";
import type { Walkthrough, WalkthroughStep } from "./types.js";

export interface MarkdownOptions {
  readonly title?: string;
  readonly repoRoot?: string;
  readonly includeSource?: boolean;
  readonly languageHint?: (filePath: string) => string;
}

function detectLang(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return "";
  const ext = filePath.slice(dot + 1).toLowerCase();
  switch (ext) {
    case "ts":
    case "tsx":
      return "ts";
    case "js":
    case "jsx":
      return "js";
    case "py":
      return "python";
    case "go":
      return "go";
    default:
      return ext;
  }
}

function readSourceSlice(
  absPath: string,
  startLine: number,
  endLine: number
): string | null {
  try {
    const text = readFileSync(absPath, "utf8");
    const lines = text.split(/\r?\n/);
    const start = Math.max(0, startLine - 1);
    const end = Math.min(lines.length, endLine);
    return lines.slice(start, end).join("\n");
  } catch {
    return null;
  }
}

function renderStep(step: WalkthroughStep, opts: MarkdownOptions): string {
  const out: string[] = [];
  const inferred = step.edge?.resolution === "inferred" ? " *(inferred)*" : "";
  const pinned = step.pinned ? " *(pinned)*" : "";
  out.push(`## Step ${step.depth + 1} — symbol ${step.symbolId}${inferred}${pinned}`);
  out.push(`\`${step.span.filePath}:${step.span.startLine}-${step.span.endLine}\``);
  if (opts.includeSource !== false) {
    const abs = opts.repoRoot ? `${opts.repoRoot.replace(/\/$/, "")}/${step.span.filePath}` : step.span.filePath;
    const source = readSourceSlice(abs, step.span.startLine, step.span.endLine);
    if (source !== null) {
      const lang = opts.languageHint?.(step.span.filePath) ?? detectLang(step.span.filePath);
      out.push("```" + lang);
      out.push(source);
      out.push("```");
    }
  }
  if (step.edge?.candidateTargets && step.edge.candidateTargets.length > 0) {
    out.push(
      `Candidates: ${step.edge.candidateTargets.map((c) => `\`${c}\``).join(", ")}`
    );
  }
  return out.join("\n\n");
}

export function renderWalkthroughMarkdown(
  walkthrough: Walkthrough,
  opts: MarkdownOptions = {}
): string {
  const out: string[] = [];
  const title = opts.title ?? `Walkthrough: entry ${walkthrough.entryPointSymbolId}`;
  out.push(`# ${title}`);
  out.push(`_id: \`${walkthrough.id}\` · level: ${walkthrough.level} · steps: ${walkthrough.steps.length}_`);
  if (walkthrough.adapterRoot) {
    out.push(
      `_Adapter root: \`${walkthrough.adapterRoot.id}\` (${walkthrough.adapterRoot.framework})_`
    );
  }
  for (const step of walkthrough.steps) {
    out.push(renderStep(step, opts));
  }
  return out.join("\n\n") + "\n";
}
