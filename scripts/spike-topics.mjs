#!/usr/bin/env node
// Spike D — Identifier topic modeling.
// Tokenize CamelCase + snake_case from symbol names + file basenames.
// Compute TF-IDF over symbols-as-docs; each symbol gets a "topic" = highest
// TF-IDF token in its bag. Group by topic.
//
// No graph signals — purely lexical. Tests whether names carry enough
// architectural information to recover subsystems.
//
// Usage: node scripts/spike-topics.mjs /tmp/chi

import { DatabaseSync } from "node:sqlite";
import { resolve, basename } from "node:path";
import { existsSync } from "node:fs";

const repoArg = process.argv[2] ?? "/tmp/chi";
const dbPath = resolve(repoArg, ".dora/index.db");
if (!existsSync(dbPath)) {
  console.error(`no index at ${dbPath}`);
  process.exit(1);
}

const EXCLUDE = (process.env.SPIKE_EXCLUDE ?? "_examples/,_test.go").split(",").filter(Boolean);
const isExcluded = (p) => EXCLUDE.some((n) => p.includes(n));

const STOPWORDS = new Set([
  "get",
  "set",
  "new",
  "make",
  "do",
  "is",
  "has",
  "with",
  "from",
  "to",
  "of",
  "by",
  "go",
  "js",
  "ts",
  "py",
  "mjs",
  "tsx",
  "jsx",
  "test",
  "tests",
  "main",
  "src",
  "lib",
  "the",
  "and",
  "or",
  "for",
  "if",
  "fn",
  "func",
  "method",
  "type",
  "var",
  "const",
  "internal",
  "pkg",
  "cmd",
  "util",
  "utils",
  "helper",
  "helpers",
  "common",
]);

function tokenize(s) {
  // Split CamelCase: HttpHandler → Http, Handler. snake_case: http_handler → http, handler.
  // Lowercase. Filter stopwords + len<2.
  return s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[_\W]+/)
    .map((t) => t.toLowerCase())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

const t0 = Date.now();
const db = new DatabaseSync(dbPath, { readOnly: true });

const rows = db
  .prepare(
    `
  SELECT s.id, s.name, s.fq_name, s.kind, f.path AS file_path,
         COALESCE(p.score, 0) AS pr
  FROM symbols s
  JOIN files f ON f.id = s.file_id
  LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
`
  )
  .all()
  .filter((s) => !isExcluded(s.file_path));

// Build token bags per symbol.
const bags = new Map(); // id -> Map<token, count>
const docFreq = new Map(); // token -> doc count
for (const r of rows) {
  const bag = new Map();
  const tokens = [...tokenize(r.name), ...tokenize(basename(r.file_path).replace(/\.[a-z]+$/, ""))];
  for (const t of tokens) bag.set(t, (bag.get(t) ?? 0) + 1);
  bags.set(r.id, bag);
  for (const t of bag.keys()) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
}
const N = rows.length;

// Pick "topic vocabulary": tokens that appear in 2-20% of all docs (rare but recurring).
const minDF = Math.max(3, Math.floor(N * 0.01));
const maxDF = Math.floor(N * 0.2);
const topicVocab = new Set(
  [...docFreq.entries()].filter(([, df]) => df >= minDF && df <= maxDF).map(([t]) => t)
);

// Assign each symbol to its highest-TF-IDF token within the topic vocab.
const idf = (t) => Math.log(N / (docFreq.get(t) ?? 1));
const groups = new Map(); // topic -> [{symbol, score}]
const unassigned = [];
for (const r of rows) {
  const bag = bags.get(r.id);
  let bestT = null,
    bestScore = -1;
  for (const [t, tf] of bag) {
    if (!topicVocab.has(t)) continue;
    const s = tf * idf(t);
    if (s > bestScore) {
      bestScore = s;
      bestT = t;
    }
  }
  if (!bestT) {
    unassigned.push(r);
    continue;
  }
  if (!groups.has(bestT)) groups.set(bestT, []);
  groups.get(bestT).push({ r, score: bestScore });
}

// Sort groups, filter min size.
const subs = [...groups.entries()]
  .map(([topic, members]) => ({
    topic,
    members: members.sort((a, b) => b.r.pr - a.r.pr),
    df: docFreq.get(topic),
  }))
  .filter((g) => g.members.length >= 3)
  .sort((a, b) => b.members.length - a.members.length);

// Cross-subsystem edges.
const symToSub = new Map();
for (const g of subs) for (const m of g.members) symToSub.set(m.r.id, g.topic);
const callEdges = db
  .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
  .all();
let crossEdges = 0,
  totalSubEdges = 0;
const bridgeCounts = new Map();
for (const e of callEdges) {
  const a = symToSub.get(e.f),
    b = symToSub.get(e.t);
  if (!a || !b) continue;
  totalSubEdges++;
  if (a === b) continue;
  crossEdges++;
  const key = [a, b].sort().join(" ↔ ");
  bridgeCounts.set(key, (bridgeCounts.get(key) ?? 0) + 1);
}

// Output.
const out = [];
out.push("# Spike D: identifier topic modeling");
out.push("");
out.push(
  "_Tokenize symbol+file names, TF-IDF rank, assign each symbol to its dominant rare-but-recurring token._"
);
out.push("");
out.push(`## Subsystems (${subs.length})`);
out.push("");
for (const g of subs) {
  out.push(`### topic:${g.topic} · ${g.members.length} members · df=${g.df}`);
  // Co-occurring tokens — secondary signature.
  const co = new Map();
  for (const m of g.members) {
    for (const t of bags.get(m.r.id).keys()) {
      if (t === g.topic || !topicVocab.has(t)) continue;
      co.set(t, (co.get(t) ?? 0) + 1);
    }
  }
  const coTop = [...co.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([t, n]) => `${t}(${n})`)
    .join(", ");
  out.push(
    `**rationale:** token \`${g.topic}\` is the dominant rare token in ${g.members.length} symbol names. Co-occurring tokens: ${coTop || "(none)"}.`
  );
  out.push("**top members (by PR):**");
  for (const m of g.members.slice(0, 5)) {
    out.push(
      `- \`${m.r.fq_name}\` (${m.r.file_path}) — pr=${m.r.pr.toFixed(4)} score=${m.score.toFixed(3)}`
    );
  }
  if (g.members.length > 5) out.push(`- _+${g.members.length - 5} more_`);
  out.push("");
}

const placed = subs.reduce((s, g) => s + g.members.length, 0);
out.push("## Coverage");
out.push(`- placed: ${placed}/${N} symbols (${((placed / N) * 100).toFixed(1)}%)`);
out.push(`- unplaced (no recurring rare token): ${N - placed}`);
out.push(`- topic vocab size: ${topicVocab.size} tokens (df ∈ [${minDF}, ${maxDF}])`);
out.push("");
out.push("## Cross-subsystem coupling");
out.push(
  `- total cross-subsystem call edges: ${crossEdges} / ${totalSubEdges} (${totalSubEdges ? ((crossEdges / totalSubEdges) * 100).toFixed(1) : 0}%)`
);
const topBridges = [...bridgeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
out.push("- top bridges:");
for (const [k, n] of topBridges) out.push(`  - \`${k}\`: ${n} edges`);
out.push("");
out.push("## Meta");
out.push(`- db: ${dbPath}`);
out.push(`- exclude: ${EXCLUDE.join(", ")}`);
out.push(`- runtime: ${Date.now() - t0}ms`);
out.push(
  `- knobs: tokenization (CamelCase+snake_case), df ∈ [${minDF},${maxDF}], stopwords=${STOPWORDS.size}`
);
out.push("");

console.log(out.join("\n"));
