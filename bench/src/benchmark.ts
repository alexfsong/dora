import { performance } from "node:perf_hooks";
import { generateWalkthrough, getEntryPoints } from "@dora/core";
import { indexFixture } from "./index-fixture.js";

export interface BenchResult {
  readonly fixture: string;
  readonly fileCount: number;
  readonly symbolCount: number;
  readonly edgeCount: number;
  readonly coldIndexMs: number;
  readonly warmWalkthroughMs: number;
  readonly walkthroughRuns: number;
}

export async function runBenchmark(fixture: string, walkthroughRuns = 50): Promise<BenchResult> {
  const t0 = performance.now();
  const ix = await indexFixture(fixture);
  const coldIndexMs = performance.now() - t0;
  try {
    const eps = getEntryPoints(ix.db);
    if (eps.length === 0) {
      return {
        fixture,
        fileCount: ix.report.fileCount,
        symbolCount: ix.report.symbolCount,
        edgeCount: ix.report.edgeCount,
        coldIndexMs,
        warmWalkthroughMs: 0,
        walkthroughRuns: 0,
      };
    }
    const rootId = eps[0]!.symbolId;
    // Warm up the prepared statements once.
    generateWalkthrough(ix.db, rootId);
    const t1 = performance.now();
    for (let i = 0; i < walkthroughRuns; i++) generateWalkthrough(ix.db, rootId);
    const warmWalkthroughMs = (performance.now() - t1) / walkthroughRuns;
    return {
      fixture,
      fileCount: ix.report.fileCount,
      symbolCount: ix.report.symbolCount,
      edgeCount: ix.report.edgeCount,
      coldIndexMs,
      warmWalkthroughMs,
      walkthroughRuns,
    };
  } finally {
    ix.close();
  }
}
