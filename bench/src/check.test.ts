import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runAccuracy } from "./accuracy.js";
import { runHallucination, type HallucinationCase } from "./hallucination.js";
import { runBenchmark } from "./benchmark.js";
import { runAll } from "./check.js";

const ROOT = resolve(import.meta.dirname, "..");

describe("accuracy harness", () => {
  it("ts fixture: labeled call edges are present in the index", async () => {
    const r = await runAccuracy("ts");
    expect(r.fixture).toBe("ts");
    expect(r.recall).toBeGreaterThanOrEqual(0.5);
    expect(r.f1).toBeGreaterThanOrEqual(0.5);
  }, 30_000);

  it("py fixture: labeled call edges are present in the index", async () => {
    const r = await runAccuracy("py");
    expect(r.recall).toBeGreaterThanOrEqual(0.5);
  }, 30_000);
});

describe("hallucination harness", () => {
  it("all scripted cases pass", async () => {
    const cases = JSON.parse(
      readFileSync(resolve(ROOT, "labels/hallucination.json"), "utf8")
    ) as HallucinationCase[];
    const r = await runHallucination(cases);
    expect(r.failures, JSON.stringify(r.failures, null, 2)).toEqual([]);
    expect(r.passed).toBe(r.total);
  });

  it("flags missing expected phrase", async () => {
    const r = await runHallucination([
      {
        id: "neg-missing-phrase",
        fixture: "ts",
        span: { filePath: "greeter.ts", startLine: 1, endLine: 5 },
        scripted: "irrelevant text\n",
        expected: ["formatName"],
        forbidden: [],
        mustCiteSpan: false,
      },
    ]);
    expect(r.passed).toBe(0);
    expect(r.failures[0]?.reason).toBe("missing-phrase");
  });

  it("flags forbidden phrase", async () => {
    const r = await runHallucination([
      {
        id: "neg-forbidden",
        fixture: "ts",
        span: { filePath: "greeter.ts", startLine: 1, endLine: 5 },
        scripted: "Uses Promise to format the name.\n",
        expected: [],
        forbidden: ["Promise"],
        mustCiteSpan: false,
      },
    ]);
    expect(r.passed).toBe(0);
    expect(r.failures[0]?.reason).toBe("forbidden-phrase");
  });
});

describe("benchmark harness", () => {
  it("ts fixture cold-index + warm walkthrough are measured", async () => {
    const r = await runBenchmark("ts", 5);
    expect(r.coldIndexMs).toBeGreaterThan(0);
    expect(r.warmWalkthroughMs).toBeGreaterThanOrEqual(0);
    expect(r.fileCount).toBeGreaterThan(0);
  }, 30_000);
});

describe("threshold check", () => {
  it("runAll meets every checked-in threshold", async () => {
    const report = await runAll();
    expect(report.failures, report.failures.join("\n")).toEqual([]);
  }, 60_000);
});
