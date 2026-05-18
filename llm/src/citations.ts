import { readFileSync } from "node:fs";
import type { SpanInput } from "./provider.js";

export interface Citation {
  readonly filePath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly quote: string;
}

const CITATION_RE = /^>\s*([^\s:]+):(\d+)-(\d+)\s*$/;

// Some models render the whole citation inside a markdown blockquote (`> ` prefix
// on the fence + body too). Strip a single leading `>\s?` from each body line so
// the quoted source still compares byte-for-byte against the actual file slice.
function stripBlockquote(line: string): string {
  if (line.startsWith("> ")) return line.slice(2);
  if (line === ">") return "";
  return line;
}

export function extractCitations(text: string): Citation[] {
  const out: Citation[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = CITATION_RE.exec(lines[i] ?? "");
    if (!m) continue;
    const filePath = m[1]!;
    const startLine = Number.parseInt(m[2]!, 10);
    const endLine = Number.parseInt(m[3]!, 10);
    let j = i + 1;
    while (j < lines.length && (lines[j] ?? "").trim() === "") j++;
    const fenceOpen = stripBlockquote(lines[j] ?? "");
    if (!fenceOpen.startsWith("```")) continue;
    const buf: string[] = [];
    let k = j + 1;
    while (k < lines.length) {
      const stripped = stripBlockquote(lines[k]!);
      if (stripped.startsWith("```")) break;
      buf.push(stripped);
      k++;
    }
    if (k >= lines.length) continue;
    out.push({ filePath, startLine, endLine, quote: buf.join("\n") });
    i = k;
  }
  return out;
}

export interface CitationCheckOptions {
  readonly resolvePath?: (filePath: string) => string;
  readonly readFileText?: (absPath: string) => string | null;
}

export type CitationCheckReason =
  | "no-citations"
  | "wrong-file"
  | "range-outside-span"
  | "file-not-found"
  | "quote-mismatch";

export interface CitationCheckResult {
  readonly ok: boolean;
  readonly citations: ReadonlyArray<Citation>;
  readonly failures: ReadonlyArray<{
    readonly citation: Citation;
    readonly reason: CitationCheckReason;
  }>;
}

function defaultReader(absPath: string): string | null {
  try {
    return readFileSync(absPath, "utf8");
  } catch {
    return null;
  }
}

function slice(text: string, startLine: number, endLine: number): string {
  const lines = text.split(/\r?\n/);
  const s = Math.max(0, startLine - 1);
  const e = Math.min(lines.length, endLine);
  return lines.slice(s, e).join("\n");
}

export function checkCitations(
  text: string,
  span: SpanInput,
  opts: CitationCheckOptions = {}
): CitationCheckResult {
  const citations = extractCitations(text);
  if (citations.length === 0) {
    return { ok: false, citations, failures: [] };
  }
  const failures: { citation: Citation; reason: CitationCheckReason }[] = [];
  const resolvePath = opts.resolvePath ?? ((p: string) => p);
  const readFile = opts.readFileText ?? defaultReader;

  for (const c of citations) {
    if (c.filePath !== span.filePath) {
      failures.push({ citation: c, reason: "wrong-file" });
      continue;
    }
    if (c.startLine < span.startLine || c.endLine > span.endLine) {
      failures.push({ citation: c, reason: "range-outside-span" });
      continue;
    }
    const abs = resolvePath(c.filePath);
    const source = readFile(abs);
    if (source === null) {
      failures.push({ citation: c, reason: "file-not-found" });
      continue;
    }
    const expected = slice(source, c.startLine, c.endLine);
    if (expected.trimEnd() !== c.quote.trimEnd()) {
      failures.push({ citation: c, reason: "quote-mismatch" });
    }
  }
  return { ok: failures.length === 0, citations, failures };
}
