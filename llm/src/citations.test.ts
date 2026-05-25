import { describe, expect, it } from "vitest";
import { checkCitations, extractCitations } from "./citations.js";
import type { SpanInput } from "./provider.js";

const span: SpanInput = {
  filePath: "src/auth.ts",
  startLine: 10,
  endLine: 30,
  text: ["export function validate(t: string) {", "  return t.length > 0;", "}"].join("\n"),
};

const valid = `
The function checks the token.
> src/auth.ts:10-12
\`\`\`ts
export function validate(t: string) {
  return t.length > 0;
}
\`\`\`
`;

describe("extractCitations", () => {
  it("pulls cite + fenced quote pairs", () => {
    const cs = extractCitations(valid);
    expect(cs).toHaveLength(1);
    expect(cs[0]?.filePath).toBe("src/auth.ts");
    expect(cs[0]?.startLine).toBe(10);
    expect(cs[0]?.endLine).toBe(12);
    expect(cs[0]?.quote).toContain("validate");
  });

  it("ignores fences without preceding citation line", () => {
    const text = "```ts\nfoo\n```\n";
    expect(extractCitations(text)).toEqual([]);
  });

  // Some LLMs (observed: claude-opus-4-7) wrap the whole citation — fence + body
  // — inside a markdown blockquote so the rendered output reads as one quoted
  // block. Strip the leading `> ` so the quoted source still compares byte-for-
  // byte against the actual file slice.
  it("tolerates blockquote-wrapped fences and bodies", () => {
    const blockquoted = [
      "Description paragraph.",
      "",
      "> src/auth.ts:10-12",
      "> ```ts",
      "> export function validate(t: string) {",
      ">   return t.length > 0;",
      "> }",
      "> ```",
      "",
    ].join("\n");
    const cs = extractCitations(blockquoted);
    expect(cs).toHaveLength(1);
    expect(cs[0]?.filePath).toBe("src/auth.ts");
    expect(cs[0]?.quote).toBe("export function validate(t: string) {\n  return t.length > 0;\n}");
  });
});

describe("checkCitations", () => {
  function reader(): string | null {
    return [
      "// 1",
      "// 2",
      "// 3",
      "// 4",
      "// 5",
      "// 6",
      "// 7",
      "// 8",
      "// 9",
      "export function validate(t: string) {",
      "  return t.length > 0;",
      "}",
      "// 13",
    ].join("\n");
  }

  it("passes when citation + quote match source", () => {
    const r = checkCitations(valid, span, { readFileText: reader });
    expect(r.ok).toBe(true);
    expect(r.failures).toEqual([]);
  });

  it("fails with no-citations on empty input", () => {
    const r = checkCitations("just prose, no cites", span, { readFileText: reader });
    expect(r.ok).toBe(false);
    expect(r.citations).toEqual([]);
  });

  it("flags wrong-file citation", () => {
    const bad = `
> other/file.ts:10-12
\`\`\`ts
xxx
\`\`\`
`;
    const r = checkCitations(bad, span, { readFileText: reader });
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.reason).toBe("wrong-file");
  });

  it("flags range-outside-span", () => {
    const bad = `
> src/auth.ts:5-8
\`\`\`ts
nope
\`\`\`
`;
    const r = checkCitations(bad, span, { readFileText: reader });
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.reason).toBe("range-outside-span");
  });

  it("flags quote-mismatch when text is paraphrased", () => {
    const bad = `
> src/auth.ts:10-12
\`\`\`ts
function validate(token) {
  return token.length > 0
}
\`\`\`
`;
    const r = checkCitations(bad, span, { readFileText: reader });
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.reason).toBe("quote-mismatch");
  });

  it("flags file-not-found", () => {
    const r = checkCitations(valid, span, { readFileText: () => null });
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.reason).toBe("file-not-found");
  });

  it("line-trim mode tolerates trailing whitespace per line", () => {
    const withTrailingWs = `
> src/auth.ts:10-12
\`\`\`ts
export function validate(t: string) {
  return t.length > 0;\t
}
\`\`\`
`;
    const r = checkCitations(withTrailingWs, span, { readFileText: reader });
    expect(r.ok).toBe(true);
  });

  it("line-trim mode tolerates extra blank lines at ends", () => {
    const withBlankLines = `
> src/auth.ts:10-12
\`\`\`ts


export function validate(t: string) {
  return t.length > 0;
}


\`\`\`
`;
    const r = checkCitations(withBlankLines, span, { readFileText: reader });
    expect(r.ok).toBe(true);
  });

  it("line-trim mode accepts quote off-by-N within citation window", () => {
    // LLM cites lines 10-12 but actually quotes lines 11-12 (dropped leading
    // line). Window relaxation should still accept since the quote appears
    // within source near the cited range.
    const offByOne = `
> src/auth.ts:10-12
\`\`\`ts
  return t.length > 0;
}
\`\`\`
`;
    const r = checkCitations(offByOne, span, { readFileText: reader });
    expect(r.ok).toBe(true);
  });

  it("line-trim mode still rejects content drift", () => {
    const drifted = `
> src/auth.ts:10-12
\`\`\`ts
export function validate(token: string) {
  return token.length > 0;
}
\`\`\`
`;
    const r = checkCitations(drifted, span, { readFileText: reader });
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.reason).toBe("quote-mismatch");
  });

  it("exact mode is stricter than line-trim", () => {
    const withTrailingWs = `
> src/auth.ts:10-12
\`\`\`ts
export function validate(t: string) {
  return t.length > 0;\t
}
\`\`\`
`;
    const r = checkCitations(withTrailingWs, span, {
      readFileText: reader,
      quoteMatch: "exact",
    });
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.reason).toBe("quote-mismatch");
  });
});
