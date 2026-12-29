#!/usr/bin/env node
// Spike B — ACDC pattern-based clustering.
// Tzerpos & Holt 2000: detect named subgraph patterns from the call graph.
// Each pattern yields a subsystem with a canonical role-name.
//
// Patterns implemented (order matters — earlier wins):
//   1. Support Library — high fan-in, low fan-out (utility funcs)
//   2. Subgraph Dominator — public API symbol that dominates a reachable
//      subgraph (BFS, claim symbols only reachable through this head)
//   3. Source File — fall-through; remaining symbols cluster by their file
//
// Usage: node scripts/spike-acdc.mjs /tmp/chi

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

const symById = new Map(rows.map((s) => [s.id, s]));

const callEdges = db
  .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
  .all()
  .filter((e) => symById.has(e.f) && symById.has(e.t));

// Build adjacency.
const outAdj = new Map();
const inAdj = new Map();
for (const id of symById.keys()) {
  outAdj.set(id, new Set());
  inAdj.set(id, new Set());
}
for (const e of callEdges) {
  if (e.f === e.t) continue;
  outAdj.get(e.f).add(e.t);
  inAdj.get(e.t).add(e.f);
}

const fanIn = (id) => inAdj.get(id).size;
const fanOut = (id) => outAdj.get(id).size;

// Track which symbol belongs to which subsystem.
const assigned = new Map(); // id -> subsystem-name
const subs = []; // [{name, role, members:[ids], rationale}]

function claim(name, role, ids, rationale) {
  const fresh = ids.filter((id) => !assigned.has(id));
  if (fresh.length < 2) return;
  for (const id of fresh) assigned.set(id, name);
  subs.push({ name, role, members: fresh, rationale });
}

// --- Pattern 1: Support Library ---
// Symbols with fan-in ≥ 4 and fan-out ≤ 1, in the same file → "utility" cluster.
{
  const candidates = [...symById.keys()].filter(
    (id) => fanIn(id) >= 4 && fanOut(id) <= 1 && symById.get(id).kind !== "type"
  );
  // Group by file.
  const byFile = new Map();
  for (const id of candidates) {
    const f = symById.get(id).file_path;
    if (!byFile.has(f)) byFile.set(f, []);
    byFile.get(f).push(id);
  }
  for (const [path, ids] of byFile) {
    if (ids.length < 2) continue;
    const base = basename(path).replace(/\.[a-z]+$/, "");
    claim(
      `support:${base}`,
      "Support Library",
      ids,
      `${ids.length} symbols in \`${path}\` each have ≥4 incoming calls and ≤1 outgoing call (high fan-in utility pattern).`
    );
  }
}

// --- Pattern 2: Subgraph Dominator ---
// Public-API symbol (exported in Go: uppercase first letter) with reachable
// subgraph that no other public-API can reach. Greedy: walk highest-PR public
// symbols first; BFS claims only symbols not yet assigned.
{
  const publicHeads = [...symById.values()]
    .filter((s) => /^[A-Z]/.test(s.name) && (s.kind === "function" || s.kind === "method"))
    .sort((a, b) => b.pr - a.pr);

  for (const head of publicHeads) {
    if (assigned.has(head.id)) continue;
    // BFS over outAdj, claim only unassigned reachable.
    const seen = new Set([head.id]);
    const queue = [head.id];
    while (queue.length) {
      const cur = queue.shift();
      for (const next of outAdj.get(cur)) {
        if (seen.has(next)) continue;
        if (assigned.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    const ids = [...seen];
    if (ids.length < 3) continue;
    claim(
      `dominator:${head.name}`,
      "Subgraph Dominator",
      ids,
      `${ids.length - 1} symbols reachable from public head \`${head.fq_name}\` via call edges, not previously claimed.`
    );
  }
}

// --- Pattern 3: Source File fallback ---
// Remaining symbols cluster by file.
{
  const remaining = [...symById.keys()].filter((id) => !assigned.has(id));
  const byFile = new Map();
  for (const id of remaining) {
    const f = symById.get(id).file_path;
    if (!byFile.has(f)) byFile.set(f, []);
    byFile.get(f).push(id);
  }
  for (const [path, ids] of byFile) {
    if (ids.length < 2) continue;
    const base = basename(path).replace(/\.[a-z]+$/, "");
    claim(
      `source-file:${base}`,
      "Source File",
      ids,
      `${ids.length} unclaimed symbols co-located in \`${path}\` (fallback grouping).`
    );
  }
}

// Sort by size desc.
subs.sort((a, b) => b.members.length - a.members.length);

// Cross-subsystem edges.
let crossEdges = 0;
const bridgeCounts = new Map();
for (const e of callEdges) {
  const a = assigned.get(e.f);
  const b = assigned.get(e.t);
  if (!a || !b || a === b) continue;
  crossEdges++;
  const key = [a, b].sort().join(" ↔ ");
  bridgeCounts.set(key, (bridgeCounts.get(key) ?? 0) + 1);
}

// Output.
const out = [];
out.push("# Spike B: ACDC patterns");
out.push("");
out.push(
  "_Detect named architectural patterns from call graph: Support Library → Subgraph Dominator → Source File._"
);
out.push("");
const roleCounts = subs.reduce((m, s) => (m.set(s.role, (m.get(s.role) ?? 0) + 1), m), new Map());
out.push(`## Patterns detected`);
out.push("");
for (const [role, n] of roleCounts) out.push(`- **${role}**: ${n} subsystems`);
out.push("");
out.push(`## Subsystems (${subs.length})`);
out.push("");
for (const g of subs) {
  const ms = g.members.map((id) => symById.get(id)).sort((a, b) => b.pr - a.pr);
  out.push(`### ${g.name} · ${g.members.length} members · _${g.role}_`);
  out.push(`**rationale:** ${g.rationale}`);
  out.push("**top members (by PR):**");
  for (const m of ms.slice(0, 5)) {
    out.push(`- \`${m.fq_name}\` (${m.file_path}) — pr=${m.pr.toFixed(4)}`);
  }
  if (ms.length > 5) out.push(`- _+${ms.length - 5} more_`);
  out.push("");
}

const placed = assigned.size;
out.push("## Coverage");
out.push(
  `- placed: ${placed}/${rows.length} symbols (${((placed / rows.length) * 100).toFixed(1)}%)`
);
out.push(`- unplaced (orphans): ${rows.length - placed}`);
out.push("");
out.push("## Cross-subsystem coupling");
out.push(
  `- total cross-subsystem call edges: ${crossEdges} / ${callEdges.length} (${callEdges.length ? ((crossEdges / callEdges.length) * 100).toFixed(1) : 0}%)`
);
const topBridges = [...bridgeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
out.push("- top bridges:");
for (const [k, n] of topBridges) out.push(`  - \`${k}\`: ${n} edges`);
out.push("");
out.push("## Meta");
out.push(`- db: ${dbPath}`);
out.push(`- exclude: ${EXCLUDE.join(", ")}`);
out.push(`- runtime: ${Date.now() - t0}ms`);
out.push(`- knobs: fanIn≥4 & fanOut≤1 for support-library; public-head = /^[A-Z]/`);
out.push("");

console.log(out.join("\n"));
