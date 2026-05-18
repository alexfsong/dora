import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { runAccuracy, type AccuracyResult } from "./accuracy.js";
import {
  runHallucination,
  type HallucinationCase,
  type HallucinationResult,
} from "./hallucination.js";
import { runBenchmark, type BenchResult } from "./benchmark.js";

interface Thresholds {
  accuracy: Record<string, { minPrecision: number; minRecall: number; minF1: number }>;
  hallucination: { minPassRate: number };
  performance: Record<string, { maxColdIndexMs: number; maxWarmWalkthroughMs: number }>;
}

const ROOT = resolve(import.meta.dirname, "..");
const FIXTURES = ["ts", "py", "go"] as const;

interface Report {
  accuracy: AccuracyResult[];
  hallucination: HallucinationResult;
  performance: BenchResult[];
  failures: string[];
  thresholds: Thresholds;
}

function checkAccuracy(acc: AccuracyResult[], t: Thresholds["accuracy"]): string[] {
  const out: string[] = [];
  for (const r of acc) {
    const cfg = t[r.fixture];
    if (!cfg) continue;
    if (r.precision < cfg.minPrecision) {
      out.push(`accuracy[${r.fixture}].precision ${r.precision.toFixed(3)} < ${cfg.minPrecision}`);
    }
    if (r.recall < cfg.minRecall) {
      out.push(`accuracy[${r.fixture}].recall ${r.recall.toFixed(3)} < ${cfg.minRecall}`);
    }
    if (r.f1 < cfg.minF1) {
      out.push(`accuracy[${r.fixture}].f1 ${r.f1.toFixed(3)} < ${cfg.minF1}`);
    }
  }
  return out;
}

function checkHallucination(h: HallucinationResult, t: Thresholds["hallucination"]): string[] {
  const rate = h.total === 0 ? 1 : h.passed / h.total;
  if (rate < t.minPassRate) {
    return [
      `hallucination pass-rate ${rate.toFixed(3)} < ${t.minPassRate} (failures: ${h.failures
        .map((f) => `${f.caseId}:${f.reason}`)
        .join(", ")})`,
    ];
  }
  return [];
}

function checkPerformance(p: BenchResult[], t: Thresholds["performance"]): string[] {
  const out: string[] = [];
  for (const r of p) {
    const cfg = t[r.fixture];
    if (!cfg) continue;
    if (r.coldIndexMs > cfg.maxColdIndexMs) {
      out.push(
        `performance[${r.fixture}].coldIndexMs ${r.coldIndexMs.toFixed(0)} > ${cfg.maxColdIndexMs}`
      );
    }
    if (r.warmWalkthroughMs > cfg.maxWarmWalkthroughMs) {
      out.push(
        `performance[${r.fixture}].warmWalkthroughMs ${r.warmWalkthroughMs.toFixed(2)} > ${cfg.maxWarmWalkthroughMs}`
      );
    }
  }
  return out;
}

function format(report: Report): string {
  const lines: string[] = [];
  lines.push("=== Accuracy (per fixture) ===");
  for (const r of report.accuracy) {
    lines.push(
      `  ${r.fixture}: tp=${r.truePositives} fp=${r.falsePositives} fn=${r.falseNegatives} ` +
        `precision=${r.precision.toFixed(3)} recall=${r.recall.toFixed(3)} f1=${r.f1.toFixed(3)}`
    );
    for (const m of r.missing) {
      lines.push(`    missing: ${m.fromFile}::${m.fromName} -> ${m.toFile}::${m.toName}`);
    }
  }
  lines.push("=== Hallucination ===");
  lines.push(`  ${report.hallucination.passed}/${report.hallucination.total} cases passed`);
  for (const f of report.hallucination.failures) {
    lines.push(`    ${f.caseId}: ${f.reason} — ${f.detail}`);
  }
  lines.push("=== Performance (per fixture) ===");
  for (const r of report.performance) {
    lines.push(
      `  ${r.fixture}: cold-index=${r.coldIndexMs.toFixed(0)}ms ` +
        `warm-walkthrough=${r.warmWalkthroughMs.toFixed(2)}ms (n=${r.walkthroughRuns}) ` +
        `files=${r.fileCount} symbols=${r.symbolCount} edges=${r.edgeCount}`
    );
  }
  if (report.failures.length > 0) {
    lines.push("=== Threshold violations ===");
    for (const f of report.failures) lines.push(`  ✗ ${f}`);
  } else {
    lines.push("All thresholds met ✓");
  }
  return lines.join("\n");
}

export async function runAll(): Promise<Report> {
  const thresholds = JSON.parse(
    readFileSync(resolve(ROOT, "thresholds.json"), "utf8")
  ) as Thresholds;
  const cases = JSON.parse(
    readFileSync(resolve(ROOT, "labels/hallucination.json"), "utf8")
  ) as HallucinationCase[];

  const accuracy: AccuracyResult[] = [];
  for (const f of FIXTURES) accuracy.push(await runAccuracy(f));

  const performance: BenchResult[] = [];
  for (const f of FIXTURES) performance.push(await runBenchmark(f));

  const hallucination = await runHallucination(cases);

  const failures: string[] = [
    ...checkAccuracy(accuracy, thresholds.accuracy),
    ...checkHallucination(hallucination, thresholds.hallucination),
    ...checkPerformance(performance, thresholds.performance),
  ];

  return { accuracy, hallucination, performance, failures, thresholds };
}

export async function main(): Promise<void> {
  const report = await runAll();
  const text = format(report);
  process.stdout.write(text + "\n");
  const outPath = process.env["DORA_BENCH_REPORT"];
  if (outPath) writeFileSync(outPath, JSON.stringify(report, null, 2));
  process.exit(report.failures.length === 0 ? 0 : 1);
}

export { format };
