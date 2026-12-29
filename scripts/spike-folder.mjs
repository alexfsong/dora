#!/usr/bin/env node
// Spike A — Folder baseline.
// Group symbols purely by directory structure. No graph signals.
// Floor for comparison: if the folder hierarchy IS the architecture,
// this output should already be 70-90% of the way there.
//
// Usage: node scripts/spike-folder.mjs /tmp/chi

import { DatabaseSync } from "node:sqlite";
import { resolve, dirname } from "node:path";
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

// Group by directory. For root-level files, group by file basename (without ext).
const groups = new Map();
for (const r of rows) {
  const dir = dirname(r.file_path);
  // dir is relative; "." means root.
  let key;
  if (dir === "." || dir === "") {
    // root: split by file (each .go file = its own group)
    key = `(root)/${r.file_path.replace(/\.[a-z]+$/, "")}`;
  } else {
    key = dir;
  }
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}

// Sort groups by size desc; within group sort members by PR desc.
const subs = [...groups.entries()]
  .map(([k, members]) => ({
    name: k,
    members: members.sort((a, b) => b.pr - a.pr),
  }))
  .filter((g) => g.members.length >= 2)
  .sort((a, b) => b.members.length - a.members.length);

// Cross-subsystem call edges.
const symToSub = new Map();
for (const g of subs) for (const m of g.members) symToSub.set(m.id, g.name);

const callEdges = db
  .prepare(`SELECT from_symbol_id, to_symbol_id FROM edges WHERE kind = 'call'`)
  .all();
let crossEdges = 0;
const bridgeCounts = new Map();
for (const e of callEdges) {
  const a = symToSub.get(e.from_symbol_id);
  const b = symToSub.get(e.to_symbol_id);
  if (!a || !b || a === b) continue;
  crossEdges++;
  const key = [a, b].sort().join(" ↔ ");
  bridgeCounts.set(key, (bridgeCounts.get(key) ?? 0) + 1);
}

// Output.
const out = [];
out.push("# Spike A: folder baseline");
out.push("");
out.push("_Group symbols by directory; root-level files split by basename. No graph signals._");
out.push("");
out.push(`## Subsystems (${subs.length})`);
out.push("");
for (const g of subs) {
  out.push(`### ${g.name} · ${g.members.length} members`);
  const dominantKind = mode(g.members.map((m) => m.kind));
  out.push(
    `**rationale:** all ${g.members.length} symbols share path \`${g.name}\` (dominant kind: ${dominantKind}).`
  );
  out.push("**top members (by PR):**");
  for (const m of g.members.slice(0, 5)) {
    out.push(`- \`${m.fq_name}\` (${m.file_path}) — pr=${m.pr.toFixed(4)}`);
  }
  if (g.members.length > 5) out.push(`- _+${g.members.length - 5} more_`);
  out.push("");
}

const placed = subs.reduce((s, g) => s + g.members.length, 0);
out.push("## Coverage");
out.push(
  `- placed: ${placed}/${rows.length} symbols (${((placed / rows.length) * 100).toFixed(1)}%)`
);
out.push(`- orphan singletons: ${rows.length - placed}`);
out.push("");
out.push("## Cross-subsystem coupling");
out.push(
  `- total cross-subsystem call edges: ${crossEdges} / ${callEdges.length} (${((crossEdges / callEdges.length) * 100).toFixed(1)}%)`
);
const topBridges = [...bridgeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
out.push("- top bridges:");
for (const [k, n] of topBridges) out.push(`  - \`${k}\`: ${n} edges`);
out.push("");
out.push("## Meta");
out.push(`- db: ${dbPath}`);
out.push(`- exclude: ${EXCLUDE.join(", ")}`);
out.push(`- runtime: ${Date.now() - t0}ms`);
out.push(`- knobs: none (deterministic)`);
out.push("");

console.log(out.join("\n"));

function mode(arr) {
  const c = new Map();
  for (const x of arr) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}
