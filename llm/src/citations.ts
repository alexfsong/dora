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

export type QuoteMatchMode = "exact" | "line-trim";

export interface CitationCheckOptions {
  readonly resolvePath?: (filePath: string) => string;
  readonly readFileText?: (absPath: string) => string | null;
  /**
   * exact: byte-for-byte after trimEnd of whole block.
   * line-trim: trim trailing whitespace per line + drop empty leading/trailing
   *   lines before compare. Tolerant to formatting drift (tabs→spaces, trailing
   *   spaces stripped by editors) while still requiring content match.
   * Default: "line-trim".
   */
  readonly quoteMatch?: QuoteMatchMode;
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

function normalizeLineTrim(text: string): string {
  // Strip leading + trailing whitespace per line (LLM often re-indents tabs
  // as spaces or vice-versa); collapse internal whitespace runs to a single
  // space; drop empty leading/trailing lines.
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\t ]+|[\t ]+$/g, "").replace(/[\t ]+/g, " "));
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.join("\n");
}

function quotesEqual(expected: string, actual: string, mode: QuoteMatchMode): boolean {
  if (mode === "exact") return expected.trimEnd() === actual.trimEnd();
  return normalizeLineTrim(expected) === normalizeLineTrim(actual);
}

// In line-trim mode, also accept the quote if its normalized form appears as
// a contiguous block within a window around the cited range. LLMs often miss
// the exact start line by 1-2 (e.g. omitting a leading comment line). The
// window keeps the relaxation bounded so the cite still has to be in the
// neighborhood, not anywhere in the file.
function quoteAppearsNearby(
  fullSource: string,
  startLine: number,
  endLine: number,
  actual: string,
  windowLines: number
): boolean {
  const sourceLines = fullSource.split(/\r?\n/);
  const actualNorm = normalizeLineTrim(actual);
  if (actualNorm.length === 0) return false;
  const lo = Math.max(0, startLine - 1 - windowLines);
  const hi = Math.min(sourceLines.length, endLine + windowLines);
  const window = sourceLines.slice(lo, hi).join("\n");
  return normalizeLineTrim(window).includes(actualNorm);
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
  const quoteMatch: QuoteMatchMode = opts.quoteMatch ?? "line-trim";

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
    if (quotesEqual(expected, c.quote, quoteMatch)) continue;
    if (
      quoteMatch === "line-trim" &&
      quoteAppearsNearby(source, c.startLine, c.endLine, c.quote, 5)
    ) {
      continue;
    }
    failures.push({ citation: c, reason: "quote-mismatch" });
  }
  return { ok: failures.length === 0, citations, failures };
}
