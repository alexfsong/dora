import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openCodeIndex } from "@dora/core";
import { MissingSpanError, chat, narrate } from "./narrate.js";
import type { CompletionRequest, LLMProvider, PromptInput, SpanInput } from "./provider.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function freshDb(): { db: DatabaseSync; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "dora-narr-"));
  tmpDirs.push(dir);
  const idx = openCodeIndex({ path: join(dir, ".dora", "index.db") });
  return { db: idx.db, close: () => idx.close() };
}

const sourceFile = [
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
].join("\n");

const span: SpanInput = {
  filePath: "src/auth.ts",
  startLine: 10,
  endLine: 12,
  text: sourceFile.split("\n").slice(9, 12).join("\n"),
};

function makeInput(extra: Partial<PromptInput> = {}): PromptInput {
  return {
    span,
    callers: [],
    callees: [],
    ...extra,
  };
}

function makeProvider(responses: ReadonlyArray<string>): LLMProvider {
  let i = 0;
  return {
    id: "fake",
    defaultModelId: "fake-model",
    async complete(_req: CompletionRequest) {
      const text = responses[i] ?? responses[responses.length - 1] ?? "";
      i += 1;
      return { text, modelId: "fake-model" };
    },
  };
}

const goodAnswer = `
The function validates a token.
> src/auth.ts:10-12
\`\`\`ts
export function validate(t: string) {
  return t.length > 0;
}
\`\`\`
`;

const badAnswer = `It does some validation but no citation.`;

describe("narrate", () => {
  it("throws MissingSpanError when span is empty", async () => {
    const provider = makeProvider([goodAnswer]);
    await expect(
      narrate(provider, makeInput({ span: { ...span, text: "" } }))
    ).rejects.toBeInstanceOf(MissingSpanError);
  });

  it("returns verified on first-shot pass", async () => {
    const provider = makeProvider([goodAnswer]);
    const out = await narrate(provider, makeInput(), { readFileText: () => sourceFile });
    expect(out.status).toBe("verified");
    expect(out.attempts).toBe(1);
    expect(out.citations).toHaveLength(1);
  });

  it("retries once on failure then succeeds", async () => {
    const provider = makeProvider([badAnswer, goodAnswer]);
    const out = await narrate(provider, makeInput(), { readFileText: () => sourceFile });
    expect(out.status).toBe("verified");
    expect(out.attempts).toBe(2);
  });

  it("degrades after second failure", async () => {
    const provider = makeProvider([badAnswer, badAnswer]);
    const out = await narrate(provider, makeInput(), { readFileText: () => sourceFile });
    expect(out.status).toBe("degraded");
    expect(out.attempts).toBe(2);
    expect(out.text).toContain("Could not verify");
    expect(out.degradedReason).toBe("no-citations");
  });
});

describe("narrate cache", () => {
  it("uses cache on second call with unchanged content", async () => {
    const { db, close } = freshDb();
    try {
      let calls = 0;
      const provider: LLMProvider = {
        id: "fake",
        defaultModelId: "fake-model",
        async complete(_req: CompletionRequest) {
          calls += 1;
          return { text: goodAnswer, modelId: "fake-model" };
        },
      };
      const opts = {
        readFileText: () => sourceFile,
        cache: { db, stepOrSymbolId: "step-X" },
      };
      const first = await narrate(provider, makeInput(), opts);
      expect(first.attempts).toBe(1);
      expect(calls).toBe(1);
      const second = await narrate(provider, makeInput(), opts);
      expect(second.attempts).toBe(0);
      expect(calls).toBe(1);
      expect(second.text).toBe(first.text);
    } finally {
      close();
    }
  });

  it("misses cache when span text changes", async () => {
    const { db, close } = freshDb();
    try {
      let calls = 0;
      const provider: LLMProvider = {
        id: "fake",
        defaultModelId: "fake-model",
        async complete(_req: CompletionRequest) {
          calls += 1;
          return { text: goodAnswer, modelId: "fake-model" };
        },
      };
      await narrate(provider, makeInput(), {
        readFileText: () => sourceFile,
        cache: { db, stepOrSymbolId: "step-Y" },
      });
      await narrate(
        provider,
        makeInput({ span: { ...span, text: span.text + "\n// touched" } }),
        { readFileText: () => sourceFile, cache: { db, stepOrSymbolId: "step-Y" } }
      );
      expect(calls).toBe(2);
    } finally {
      close();
    }
  });
});

describe("chat", () => {
  it("requires a userQuestion", async () => {
    const provider = makeProvider([goodAnswer]);
    await expect(chat(provider, makeInput())).rejects.toThrow("userQuestion");
  });

  it("verifies a cited answer", async () => {
    const provider = makeProvider([goodAnswer]);
    const out = await chat(provider, makeInput({ userQuestion: "what does this do?" }), {
      readFileText: () => sourceFile,
    });
    expect(out.status).toBe("verified");
  });
});
