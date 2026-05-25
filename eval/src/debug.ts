import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import {
  buildNodeNarrationPrompt,
  checkCitations,
  createClaudeCliProvider,
  type PromptInput,
} from "@dora/llm";
import { loadFixtures } from "./load.js";

async function main(): Promise<void> {
  const fixtureId = process.argv[2];
  if (!fixtureId) {
    console.error("usage: debug <fixtureId> [repoPath]");
    process.exit(2);
  }
  const repoPath = process.argv[3] ?? "/tmp/chi";
  const fixtures = loadFixtures(
    resolve(import.meta.dirname, "../fixtures/chi-spans.jsonl"),
    repoPath
  );
  const f = fixtures.find((x) => x.id === fixtureId);
  if (!f) {
    console.error(`unknown fixture: ${fixtureId}`);
    process.exit(2);
  }

  const input: PromptInput = {
    span: f.span,
    callers: [],
    callees: [],
  };
  const prompt = buildNodeNarrationPrompt(input);
  const provider = createClaudeCliProvider({});
  const modelId = provider.defaultModelId;
  console.log(`fixture=${f.id} model=${modelId}`);

  const resp = await provider.complete({
    system: prompt.system,
    user: prompt.user,
    modelId,
  });

  console.log("\n=== RAW LLM TEXT ===");
  console.log(resp.text);

  const check = checkCitations(resp.text, f.span, {
    resolvePath: (p) => resolve(repoPath, p),
    readFileText: (abs) => {
      try {
        return readFileSync(abs, "utf8");
      } catch {
        return null;
      }
    },
  });

  console.log("\n=== POST-CHECK ===");
  console.log("ok:", check.ok);
  console.log("citations:", check.citations.length);
  for (const f2 of check.failures) {
    console.log(
      `FAIL ${f2.reason} @ ${f2.citation.filePath}:${f2.citation.startLine}-${f2.citation.endLine}`
    );
    const disk = readFileSync(resolve(repoPath, f2.citation.filePath), "utf8")
      .split(/\r?\n/)
      .slice(f2.citation.startLine - 1, f2.citation.endLine)
      .join("\n");
    console.log("--- DISK ---");
    console.log(disk);
    console.log("--- LLM QUOTE ---");
    console.log(f2.citation.quote);
    console.log("--- END ---");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
