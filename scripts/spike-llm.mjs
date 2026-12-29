#!/usr/bin/env node
// Spike E — LLM partition with verification.
// Feed structural facts (top symbols, edges, files) to claude-cli; ask for
// subsystems with member lists + rationale. Verify every claimed member
// exists in the index and is connected to its claimed siblings.
//
// Usage:
//   node scripts/spike-llm.mjs /tmp/chi             # runs claude
//   node scripts/spike-llm.mjs /tmp/chi --dry       # only emits the prompt
//   node scripts/spike-llm.mjs /tmp/chi --resp=path # uses a captured response

import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const flags = Object.fromEntries(
  args
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, v] = a.replace(/^--/, "").split("=");
      return [k, v ?? "true"];
    })
);
const repoArg = args.find((a) => !a.startsWith("--")) ?? "/tmp/chi";
const dbPath = resolve(repoArg, ".dora/index.db");
if (!existsSync(dbPath)) {
  console.error(`no index at ${dbPath}`);
  process.exit(1);
}

const TOP_K = Number(flags["top-k"] ?? 60);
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

const fqToId = new Map(rows.map((s) => [s.fq_name, s.id]));
const idToRow = new Map(rows.map((s) => [s.id, s]));

// Multi-index for LLM-output resolution: LLM may emit `name`, `file.go::name`,
// `pkg/file.go::name`, etc. Match by bare name with optional file disambig.
const nameIndex = new Map();
for (const r of rows) {
  if (!nameIndex.has(r.name)) nameIndex.set(r.name, []);
  nameIndex.get(r.name).push(r);
}
function resolveMember(raw) {
  if (typeof raw !== "string") return null;
  // Strip leading file/path hint. LLM may emit `file.go::Name`, `file.go:Name`,
  // `pkg/file.go::Name`, or just `Name`.
  let bareName,
    fileHint = null;
  if (raw.includes("::")) {
    const parts = raw.split("::");
    bareName = parts[parts.length - 1].trim();
    fileHint = parts.slice(0, -1).join("::").trim();
  } else if (/\.(go|ts|tsx|js|jsx|py):/.test(raw)) {
    const idx = raw.lastIndexOf(":");
    fileHint = raw.slice(0, idx).trim();
    bareName = raw.slice(idx + 1).trim();
  } else {
    bareName = raw.trim();
  }
  // exact fq_name match first
  if (fqToId.has(raw)) return idToRow.get(fqToId.get(raw));
  if (fqToId.has(bareName)) {
    // unique fq_name match
    const candidates = nameIndex.get(bareName) ?? [];
    if (candidates.length === 1) return candidates[0];
    if (fileHint) {
      const matched = candidates.find(
        (c) => c.file_path.endsWith(fileHint) || c.file_path.includes(fileHint)
      );
      if (matched) return matched;
    }
    return candidates[0]; // ambiguous — pick first
  }
  const candidates = nameIndex.get(bareName) ?? [];
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  if (fileHint) {
    const matched = candidates.find(
      (c) => c.file_path.endsWith(fileHint) || c.file_path.includes(fileHint)
    );
    if (matched) return matched;
  }
  return candidates[0];
}

const top = [...rows].sort((a, b) => b.pr - a.pr).slice(0, TOP_K);
const topIds = new Set(top.map((s) => s.id));

const callEdges = db
  .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
  .all()
  .filter((e) => idToRow.has(e.f) && idToRow.has(e.t));

const skeletonEdges = callEdges.filter((e) => topIds.has(e.f) && topIds.has(e.t));

// File summary: count of symbols per file (filtered).
const filesByPath = new Map();
for (const s of rows) {
  if (!filesByPath.has(s.file_path)) filesByPath.set(s.file_path, 0);
  filesByPath.set(s.file_path, filesByPath.get(s.file_path) + 1);
}
const filesList = [...filesByPath.entries()].sort((a, b) => b[1] - a[1]);

// Build prompt.
const prompt = buildPrompt({ top, skeletonEdges, filesList });

if (flags.dry) {
  console.log(prompt);
  process.exit(0);
}

let responseText;
if (flags.resp) {
  responseText = readFileSync(flags.resp, "utf8");
} else {
  console.error(`calling claude-cli (top-k=${TOP_K}, prompt ≈ ${prompt.length} chars)...`);
  const r = spawnSync("claude", ["-p", prompt, "--output-format", "text"], {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (r.status !== 0) {
    console.error("claude failed:", r.stderr || r.error);
    process.exit(1);
  }
  responseText = r.stdout;
  // Save raw response for inspection.
  const respPath = resolve(repoArg, ".dora/spike-llm.raw.json");
  writeFileSync(respPath, responseText);
  console.error(`raw response saved to ${respPath}`);
}

// Extract JSON.
const jsonStart = responseText.indexOf("[");
const jsonEnd = responseText.lastIndexOf("]");
if (jsonStart < 0 || jsonEnd < 0) {
  console.error("no JSON array in LLM response");
  console.error(responseText.slice(0, 500));
  process.exit(1);
}
const proposals = JSON.parse(responseText.slice(jsonStart, jsonEnd + 1));

// Verify each subsystem.
const out = [];
out.push("# Spike E: LLM partition with verification");
out.push("");
out.push(
  `_LLM proposes subsystems over top-${TOP_K} PR symbols + ${skeletonEdges.length} skeleton edges. Each claim verified against the index._`
);
out.push("");

// Build adjacency for verification.
const adj = new Map();
for (const id of idToRow.keys()) adj.set(id, new Set());
for (const e of callEdges) {
  adj.get(e.f).add(e.t);
  adj.get(e.t).add(e.f);
}

const verified = [];
let totalHallucinated = 0;
let totalMembers = 0;
const assigned = new Map();

for (const p of proposals) {
  const memberIds = [];
  const hallucinated = [];
  for (const fq of p.members ?? []) {
    const row = resolveMember(fq);
    if (!row) {
      hallucinated.push(fq);
      continue;
    }
    memberIds.push(row.id);
  }
  totalMembers += (p.members ?? []).length;
  totalHallucinated += hallucinated.length;

  // Connectivity: % of members connected to ≥1 other member by a call edge.
  const memberSet = new Set(memberIds);
  let connected = 0;
  for (const id of memberIds) {
    for (const nb of adj.get(id)) {
      if (memberSet.has(nb) && nb !== id) {
        connected++;
        break;
      }
    }
  }
  const connectivityPct = memberIds.length > 0 ? (connected / memberIds.length) * 100 : 0;
  for (const id of memberIds) if (!assigned.has(id)) assigned.set(id, p.name);

  verified.push({ ...p, memberIds, hallucinated, connectivityPct });
}

out.push(`## Subsystems (${verified.length})`);
out.push("");
for (const v of verified) {
  const ms = v.memberIds.map((id) => idToRow.get(id)).sort((a, b) => b.pr - a.pr);
  const status = v.connectivityPct >= 50 ? "✓" : "⚠ low-connectivity";
  out.push(`### ${v.name} · ${v.memberIds.length} verified members · ${status}`);
  out.push(`**purpose:** ${v.purpose ?? "(LLM omitted)"}`);
  out.push(`**rationale (LLM):** ${v.rationale ?? "(none)"}`);
  out.push(
    `**verification:** ${v.connectivityPct.toFixed(0)}% of members connected to ≥1 sibling. ${v.hallucinated.length} hallucinated fq_names: ${v.hallucinated.slice(0, 3).join(", ") || "none"}.`
  );
  out.push("**verified members (by PR):**");
  for (const m of ms.slice(0, 5)) {
    out.push(`- \`${m.fq_name}\` (${m.file_path}) — pr=${m.pr.toFixed(4)}`);
  }
  if (ms.length > 5) out.push(`- _+${ms.length - 5} more_`);
  out.push("");
}

// Cross-subsystem coupling.
let crossEdges = 0,
  totalSubEdges = 0;
const bridgeCounts = new Map();
for (const e of callEdges) {
  const a = assigned.get(e.f),
    b = assigned.get(e.t);
  if (!a || !b) continue;
  totalSubEdges++;
  if (a === b) continue;
  crossEdges++;
  const key = [a, b].sort().join(" ↔ ");
  bridgeCounts.set(key, (bridgeCounts.get(key) ?? 0) + 1);
}

out.push("## Coverage");
out.push(
  `- LLM placed (verified): ${assigned.size}/${TOP_K} top symbols (${((assigned.size / TOP_K) * 100).toFixed(1)}%)`
);
out.push(
  `- Total members LLM proposed: ${totalMembers}; hallucinated (fq_name not found): ${totalHallucinated} (${totalMembers ? ((totalHallucinated / totalMembers) * 100).toFixed(1) : 0}%)`
);
out.push("");
out.push("## Cross-subsystem coupling");
out.push(`- cross-sub call edges (among assigned): ${crossEdges} / ${totalSubEdges}`);
const topBridges = [...bridgeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
out.push("- top bridges:");
for (const [k, n] of topBridges) out.push(`  - \`${k}\`: ${n} edges`);
out.push("");
out.push("## Meta");
out.push(`- db: ${dbPath}`);
out.push(`- top-K: ${TOP_K}`);
out.push(`- skeleton edges sent: ${skeletonEdges.length}`);
out.push(`- runtime: ${Date.now() - t0}ms`);
out.push(`- knobs: prompt template, top-K, output-format text`);
out.push("");

console.log(out.join("\n"));

function buildPrompt({ top, skeletonEdges, filesList }) {
  const lines = [];
  lines.push("You are analyzing the architecture of a software repository.");
  lines.push(
    "Group the listed symbols into 5-8 cohesive SUBSYSTEMS based on the call graph and file co-location."
  );
  lines.push(
    'Each subsystem must have a recognizable architectural role (e.g. "radix-tree router", "middleware chain", "response writer stack").'
  );
  lines.push("");
  lines.push("## Files (path → symbol count)");
  for (const [p, n] of filesList.slice(0, 40)) lines.push(`- ${p} (${n})`);
  if (filesList.length > 40) lines.push(`- ... +${filesList.length - 40} more files`);
  lines.push("");
  lines.push(`## Top ${top.length} symbols (by PageRank)`);
  for (const s of top) {
    lines.push(`- \`${s.fq_name}\` (${s.kind}) @ ${s.file_path} [pr=${s.pr.toFixed(4)}]`);
  }
  lines.push("");
  lines.push(`## Skeleton call edges among these ${top.length} symbols (${skeletonEdges.length})`);
  const fqOf = (id) => idToRow.get(id)?.fq_name;
  for (const e of skeletonEdges.slice(0, 200)) {
    lines.push(`- ${fqOf(e.f)} → ${fqOf(e.t)}`);
  }
  if (skeletonEdges.length > 200) lines.push(`- ... +${skeletonEdges.length - 200} more`);
  lines.push("");
  lines.push("## Output");
  lines.push("Return ONLY a JSON array, no prose, no markdown fences.");
  lines.push(
    'Each element: { "name": string (kebab-case), "purpose": string (one sentence), "members": [fq_name strings — must be drawn from the symbols list above; do not invent names], "rationale": string (cite specific symbols or edges that justify the grouping) }'
  );
  lines.push("Every member fq_name MUST appear verbatim in the Top symbols list above.");
  lines.push("It is OK to leave some symbols unassigned if they don't fit.");
  return lines.join("\n");
}
