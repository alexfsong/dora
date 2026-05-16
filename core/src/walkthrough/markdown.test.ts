import { describe, it, expect } from "vitest";
import { renderWalkthroughMarkdown } from "./markdown.js";
import type { Walkthrough } from "./types.js";

const w: Walkthrough = {
  id: "abc123",
  entryPointSymbolId: 1,
  level: "L4",
  knobs: { maxDepth: 8, minImportance: 0, pins: [], level: "L4" },
  steps: [
    {
      id: "stepa",
      entryPointSymbolId: 1,
      symbolId: 1,
      pathSymbolIds: [1],
      depth: 0,
      level: "L4",
      span: { filePath: "src/auth.ts", startLine: 10, startCol: 0, endLine: 20, endCol: 0 },
      importance: 1,
      pinned: false,
    },
    {
      id: "stepb",
      entryPointSymbolId: 1,
      symbolId: 2,
      pathSymbolIds: [1, 2],
      depth: 1,
      level: "L4",
      span: { filePath: "src/db.ts", startLine: 5, startCol: 0, endLine: 8, endCol: 0 },
      edge: {
        fromSymbolId: 1,
        toSymbolId: 2,
        kind: "call",
        resolution: "inferred",
        candidateTargets: [2, 7],
      },
      importance: 0.5,
      pinned: true,
    },
  ],
};

describe("renderWalkthroughMarkdown", () => {
  it("emits title + step headers + spans", () => {
    const md = renderWalkthroughMarkdown(w, { includeSource: false });
    expect(md).toContain("# Walkthrough: entry 1");
    expect(md).toContain("## Step 1 — symbol 1");
    expect(md).toContain("## Step 2 — symbol 2");
    expect(md).toContain("`src/auth.ts:10-20`");
    expect(md).toContain("`src/db.ts:5-8`");
  });

  it("marks inferred + pinned steps", () => {
    const md = renderWalkthroughMarkdown(w, { includeSource: false });
    expect(md).toContain("*(inferred)*");
    expect(md).toContain("*(pinned)*");
  });

  it("lists candidate targets when present", () => {
    const md = renderWalkthroughMarkdown(w, { includeSource: false });
    expect(md).toContain("Candidates:");
    expect(md).toContain("`2`");
    expect(md).toContain("`7`");
  });

  it("includes walkthrough id, level, and step count in metadata line", () => {
    const md = renderWalkthroughMarkdown(w, { includeSource: false });
    expect(md).toContain("id: `abc123`");
    expect(md).toContain("level: L4");
    expect(md).toContain("steps: 2");
  });

  it("notes adapter root when present", () => {
    const adapted: Walkthrough = {
      ...w,
      adapterRoot: { id: "adapter:flask:7", framework: "flask", adapterSymbolId: 7, children: [] },
    };
    const md = renderWalkthroughMarkdown(adapted, { includeSource: false });
    expect(md).toContain("Adapter root: `adapter:flask:7`");
    expect(md).toContain("(flask)");
  });

  it("respects custom title", () => {
    const md = renderWalkthroughMarkdown(w, { includeSource: false, title: "Login flow" });
    expect(md).toContain("# Login flow");
  });
});
