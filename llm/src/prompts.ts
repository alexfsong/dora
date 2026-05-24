import type { PromptInput, NeighborRef } from "./provider.js";

export const PROMPT_VERSION = "node-narration@1";
export const CHAT_PROMPT_VERSION = "scoped-chat@1";

const COMMON_SYSTEM_RULES = [
  "You explain code spans. Follow these rules without exception:",
  "1. Only describe behavior visible in the SPAN below.",
  "2. Every paragraph MUST cite a line range from SPAN using the strict format:",
  "      > path:start-end",
  "      ```lang",
  "      <verbatim quote from SPAN>",
  "      ```",
  "3. The quoted text MUST match SPAN byte-for-byte. Do not paraphrase quotes.",
  "4. If a claim cannot be supported by SPAN or CONTEXT, write `not visible here` instead.",
  "5. Do not name symbols not present in SPAN or CONTEXT.",
].join("\n");

const STRICT_NOTE =
  "\nThe previous response failed citation post-check. Be stricter: cite every claim and quote verbatim.";

function neighborBlock(label: string, refs: ReadonlyArray<NeighborRef>): string {
  if (refs.length === 0) return `${label}: (none)`;
  const lines = refs.map((r) => {
    const head = `- ${r.filePath}:${r.line} \`${r.name}\`${r.kind ? ` (${r.kind})` : ""}`;
    const sig = r.signature ? `\n    sig: ${r.signature}` : "";
    const doc = r.docLine ? `\n    doc: ${r.docLine}` : "";
    return head + sig + doc;
  });
  return `${label}:\n${lines.join("\n")}`;
}

function walkPositionBlock(wp: PromptInput["walkPosition"]): string {
  if (!wp) return "";
  const parts: string[] = [`Walk position: step ${wp.idx + 1} of ${wp.total}`];
  if (wp.prevName) parts.push(`prior: \`${wp.prevName}\``);
  if (wp.nextName) parts.push(`next: \`${wp.nextName}\``);
  return parts.join(" · ");
}

function detectLang(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return "";
  const ext = filePath.slice(dot + 1).toLowerCase();
  if (ext === "ts" || ext === "tsx") return "ts";
  if (ext === "js" || ext === "jsx") return "js";
  if (ext === "py") return "python";
  if (ext === "go") return "go";
  return ext;
}

export function buildNodeNarrationPrompt(input: PromptInput): {
  system: string;
  user: string;
  version: string;
} {
  const system = COMMON_SYSTEM_RULES + (input.strict ? STRICT_NOTE : "");
  const lang = detectLang(input.span.filePath);
  const user = [
    `# SPAN`,
    `path: ${input.span.filePath}`,
    `range: ${input.span.startLine}-${input.span.endLine}`,
    "```" + lang,
    input.span.text,
    "```",
    "",
    `# CONTEXT`,
    neighborBlock("Callers", input.callers),
    neighborBlock("Callees", input.callees),
    input.references && input.references.length > 0
      ? neighborBlock("Symbols referenced in SPAN", input.references)
      : "",
    input.siblings && input.siblings.length > 0
      ? neighborBlock("Sibling symbols (same subsystem)", input.siblings)
      : "",
    input.walkPosition ? walkPositionBlock(input.walkPosition) : "",
    input.docComment ? `\nDoc comment (from source):\n${input.docComment}` : "",
    input.moduleSummary ? `\nModule summary: ${input.moduleSummary}` : "",
    "",
    `# TASK`,
    "Explain what SPAN does in 3-6 short paragraphs. Cite every claim per the rules above.",
  ]
    .filter((s) => s !== "")
    .join("\n");
  return { system, user, version: PROMPT_VERSION };
}

export function buildScopedChatPrompt(input: PromptInput): {
  system: string;
  user: string;
  version: string;
} {
  if (!input.userQuestion) {
    throw new Error("buildScopedChatPrompt requires userQuestion");
  }
  const system = COMMON_SYSTEM_RULES + (input.strict ? STRICT_NOTE : "");
  const lang = detectLang(input.span.filePath);
  const user = [
    `# SPAN`,
    `path: ${input.span.filePath}`,
    `range: ${input.span.startLine}-${input.span.endLine}`,
    "```" + lang,
    input.span.text,
    "```",
    "",
    `# CONTEXT`,
    neighborBlock("Callers", input.callers),
    neighborBlock("Callees", input.callees),
    input.references && input.references.length > 0
      ? neighborBlock("Symbols referenced in SPAN", input.references)
      : "",
    input.siblings && input.siblings.length > 0
      ? neighborBlock("Sibling symbols (same subsystem)", input.siblings)
      : "",
    input.walkPosition ? walkPositionBlock(input.walkPosition) : "",
    input.docComment ? `\nDoc comment (from source):\n${input.docComment}` : "",
    input.moduleSummary ? `\nModule summary: ${input.moduleSummary}` : "",
    "",
    `# QUESTION`,
    input.userQuestion,
    "",
    "Answer using only SPAN + CONTEXT. Cite every claim. If the answer is not visible in SPAN or CONTEXT, say `not visible here`.",
  ].join("\n");
  return { system, user, version: CHAT_PROMPT_VERSION };
}
