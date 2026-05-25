import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { loadFixtures } from "./load.js";
import { postNarration, fetchCsrf } from "./sse-client.js";
import { scoreFixture } from "./score.js";
import type { EvalReport, FixtureResult } from "./types.js";

interface Args {
  fixtures: string;
  repo: string;
  server: string;
  out: string;
  baseline: boolean;
  concurrency: number;
}

function parseArgs(argv: string[]): Args {
  const out: Args = {
    fixtures: resolve(import.meta.dirname, "../fixtures/chi-spans.jsonl"),
    repo: "/tmp/chi",
    server: "http://127.0.0.1:7777",
    out: resolve(import.meta.dirname, "../runs/latest.json"),
    baseline: false,
    concurrency: 1,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--baseline") {
      out.baseline = true;
      out.out = resolve(import.meta.dirname, "../baseline.json");
    } else if (a === "--fixtures" && argv[i + 1]) out.fixtures = resolve(argv[++i]!);
    else if (a === "--repo" && argv[i + 1]) out.repo = resolve(argv[++i]!);
    else if (a === "--server" && argv[i + 1]) out.server = argv[++i]!;
    else if (a === "--out" && argv[i + 1]) out.out = resolve(argv[++i]!);
    else if (a === "--concurrency" && argv[i + 1]) out.concurrency = Number(argv[++i]);
  }
  return out;
}

function summarize(results: FixtureResult[]): EvalReport["byBucket"] {
  const by: EvalReport["byBucket"] = {};
  for (const r of results) {
    const b = (by[r.fixture.bucket] ||= { total: 0, passed: 0 });
    b.total += 1;
    if (r.passed) b.passed += 1;
  }
  return by;
}

function printTable(results: FixtureResult[]): void {
  const rows = results.map((r) => ({
    id: r.fixture.id,
    bucket: r.fixture.bucket,
    pass: r.passed ? "PASS" : "FAIL",
    status: r.outcome.status,
    cites: r.outcome.citations.length,
    elapsed: `${r.outcome.elapsedMs}ms`,
    failures: r.failures.map((f) => `${f.kind}:${f.detail}`).join(" | "),
  }));
  console.log("");
  for (const row of rows) {
    console.log(
      `${row.pass}  ${row.id.padEnd(32)} ${row.bucket.padEnd(13)} status=${row.status.padEnd(10)} cites=${row.cites} ${row.elapsed}`
    );
    if (row.failures) console.log(`       ${row.failures}`);
  }
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  console.log(`\n${passed}/${total} passed`);
}

async function runPool<T, R>(
  items: T[],
  worker: (t: T) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function go(): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await worker(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, go));
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const fixtures = loadFixtures(args.fixtures, args.repo);
  console.log(
    `loaded ${fixtures.length} fixtures from ${args.fixtures}\nrepo=${args.repo}\nserver=${args.server}\nout=${args.out}\nconcurrency=${args.concurrency}`
  );

  const csrf = await fetchCsrf(args.server);
  const results = await runPool(
    fixtures,
    async (f) => {
      const outcome = await postNarration(args.server, csrf, {
        stepOrSymbolId: f.stepOrSymbolId,
        span: f.span,
      });
      const scored = scoreFixture(f, outcome);
      console.log(
        `  ${scored.passed ? "ok" : "FAIL"}  ${f.id} (${f.bucket}) status=${outcome.status} ${outcome.elapsedMs}ms`
      );
      return scored;
    },
    args.concurrency
  );

  printTable(results);

  const report: EvalReport = {
    generatedAt: new Date().toISOString(),
    serverUrl: args.server,
    repoPath: args.repo,
    total: results.length,
    passed: results.filter((r) => r.passed).length,
    byBucket: summarize(results),
    results,
  };
  if (!existsSync(dirname(args.out))) mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, JSON.stringify(report, null, 2));
  console.log(`\nwrote ${args.out}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
