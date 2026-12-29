#!/usr/bin/env node
// Spike F — Hybrid (diverse-sample E + folder long-tail + D topic enrichment).
//
// Combines what the baseline 4 spikes taught us:
//   • E (LLM) names subsystems best but only sees top-K by PR — misses
//     command surface in CLI-style repos.
//   • A (folder) captures the long tail.
//   • D (topics) surfaces concern vocabulary E might miss.
//
// Pipeline:
//   1. Sample LLM input by mixed criteria: top-60 PR globally + top-2 PR
//      per file. Cap at 150 symbols. Ensures both spine + surface present.
//   2. LLM proposes 6-12 subsystems with a `role` field
//      (plumbing|command-surface|adapter|feature|data). Verify members.
//   3. Long-tail placement: each unverified symbol joins whichever
//      subsystem dominates its directory; else fallback to its dir.
//   4. Topic enrichment: each subsystem gets a 3-token D-profile from
//      its members' identifier vocabulary.
//
// Usage:
//   node scripts/spike-hybrid.mjs /tmp/chi
//   node scripts/spike-hybrid.mjs /tmp/gh --resp=/tmp/gh/.dora/spike-hybrid.raw.json

import { DatabaseSync } from "node:sqlite";
import { resolve, dirname, basename } from "node:path";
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

const TOP_K_GLOBAL = Number(flags["top-k-global"] ?? 80);
const TOP_K_PER_FILE = Number(flags["top-k-per-file"] ?? 2);
const TOP_K_PER_DIR = Number(flags["top-k-per-dir"] ?? 3);
const TOP_ENTRY_POINTS = Number(flags["top-entries"] ?? 50);
const MAX_SAMPLE = Number(flags["max-sample"] ?? 300);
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

const idToRow = new Map(rows.map((s) => [s.id, s]));
const nameIndex = new Map();
const fqToId = new Map();
for (const r of rows) {
  fqToId.set(r.fq_name, r.id);
  if (!nameIndex.has(r.name)) nameIndex.set(r.name, []);
  nameIndex.get(r.name).push(r);
}

// ---------- Sample LLM input ----------
// 1. top-K-global by PR
const sorted = [...rows].sort((a, b) => b.pr - a.pr);
const sampleIds = new Set(sorted.slice(0, TOP_K_GLOBAL).map((s) => s.id));

// 2. top-K-per-file by PR
const byFile = new Map();
for (const r of rows) {
  if (!byFile.has(r.file_path)) byFile.set(r.file_path, []);
  byFile.get(r.file_path).push(r);
}
for (const [, group] of byFile) {
  group.sort((a, b) => b.pr - a.pr);
  for (const r of group.slice(0, TOP_K_PER_FILE)) sampleIds.add(r.id);
}

// 3. top-K-per-dir by PR — ensures every directory contributes
const byDir = new Map();
for (const r of rows) {
  const d = dirname(r.file_path);
  if (!byDir.has(d)) byDir.set(d, []);
  byDir.get(d).push(r);
}
for (const [, group] of byDir) {
  group.sort((a, b) => b.pr - a.pr);
  for (const r of group.slice(0, TOP_K_PER_DIR)) sampleIds.add(r.id);
}

// 4. Top entry points by PR — surfaces command-surface symbols
const entryRows = db
  .prepare(
    `
  SELECT s.id, COALESCE(p.score, 0) AS pr
  FROM entry_points ep
  JOIN symbols s ON s.id = ep.symbol_id
  LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
`
  )
  .all()
  .filter((e) => idToRow.has(e.id))
  .sort((a, b) => b.pr - a.pr);
for (const e of entryRows.slice(0, TOP_ENTRY_POINTS)) sampleIds.add(e.id);

// 5. Cap at MAX_SAMPLE, keeping highest-PR if over.
let sample = [...sampleIds].map((id) => idToRow.get(id)).sort((a, b) => b.pr - a.pr);
if (sample.length > MAX_SAMPLE) sample = sample.slice(0, MAX_SAMPLE);
const sampledIds = new Set(sample.map((s) => s.id));

console.error(
  `sampled ${sample.length} symbols (global=${TOP_K_GLOBAL} + perFile=${TOP_K_PER_FILE} + perDir=${TOP_K_PER_DIR} + entries=${TOP_ENTRY_POINTS}, cap ${MAX_SAMPLE})`
);

// ---------- Skeleton edges + adjacency for verification ----------
const callEdges = db
  .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
  .all()
  .filter((e) => idToRow.has(e.f) && idToRow.has(e.t));
const adj = new Map();
for (const id of idToRow.keys()) adj.set(id, new Set());
for (const e of callEdges) {
  adj.get(e.f).add(e.t);
  adj.get(e.t).add(e.f);
}
const skeletonEdges = callEdges.filter((e) => sampledIds.has(e.f) && sampledIds.has(e.t));

// ---------- Build prompt ----------
const filesList = [...byFile.entries()].map(([p, g]) => [p, g.length]).sort((a, b) => b[1] - a[1]);

const prompt = buildPrompt({ sample, skeletonEdges, filesList });
const promptPath = resolve(repoArg, ".dora/spike-hybrid.prompt.txt");
writeFileSync(promptPath, prompt);
console.error(`prompt (${prompt.length} chars) saved to ${promptPath}`);

if (flags.dry) {
  console.log(prompt);
  process.exit(0);
}

// ---------- Call LLM ----------
let responseText;
if (flags.resp) {
  responseText = readFileSync(flags.resp, "utf8");
} else {
  console.error(`calling claude-cli...`);
  const r = spawnSync("claude", ["-p", prompt, "--output-format", "text"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) {
    console.error("claude failed:", r.stderr || r.error);
    process.exit(1);
  }
  responseText = r.stdout;
  const respPath = resolve(repoArg, ".dora/spike-hybrid.raw.json");
  writeFileSync(respPath, responseText);
  console.error(`raw response saved to ${respPath}`);
}

// Extract JSON array.
const jsonStart = responseText.indexOf("[");
const jsonEnd = responseText.lastIndexOf("]");
if (jsonStart < 0 || jsonEnd < 0) {
  console.error("no JSON array in LLM response");
  console.error(responseText.slice(0, 500));
  process.exit(1);
}
const proposals = JSON.parse(responseText.slice(jsonStart, jsonEnd + 1));

// ---------- Verify members ----------
function resolveMember(raw) {
  if (typeof raw !== "string") return null;
  let bareName = null,
    fileHint = null;

  // Form A: backticked identifier — `NAME` (kind) @ path/to/file
  const btMatch = raw.match(/`([^`]+)`/);
  const atMatch = raw.match(/@\s*([\w/.-]+)/);
  if (btMatch) {
    bareName = btMatch[1].trim();
    if (atMatch) fileHint = atMatch[1].trim();
  } else {
    // Strip wrapping quotes.
    raw = raw.replace(/^[`'"]+|[`'"]+$/g, "").trim();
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
  }
  // Strip trailing "()" if LLM included call syntax.
  if (bareName) bareName = bareName.replace(/\(\)$/, "").trim();
  if (fqToId.has(raw)) return idToRow.get(fqToId.get(raw));
  if (fqToId.has(bareName) && (nameIndex.get(bareName) ?? []).length === 1) {
    return nameIndex.get(bareName)[0];
  }
  const candidates = nameIndex.get(bareName) ?? [];
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  if (fileHint) {
    const m = candidates.find(
      (c) => c.file_path.endsWith(fileHint) || c.file_path.includes(fileHint)
    );
    if (m) return m;
  }
  return candidates[0];
}

const verifiedSubs = [];
const assigned = new Map(); // id -> subsystem-name
let totalMembersProposed = 0,
  totalHallucinated = 0;

for (const p of proposals) {
  const memberIds = [];
  const hallucinated = [];
  for (const raw of p.members ?? []) {
    const row = resolveMember(raw);
    if (!row) {
      hallucinated.push(raw);
      continue;
    }
    memberIds.push(row.id);
  }
  totalMembersProposed += (p.members ?? []).length;
  totalHallucinated += hallucinated.length;
  for (const id of memberIds) if (!assigned.has(id)) assigned.set(id, p.name);
  verifiedSubs.push({
    name: p.name,
    role: p.role ?? "(no role)",
    purpose: p.purpose ?? "",
    rationale: p.rationale ?? "",
    memberIds,
    hallucinated,
    source: "llm",
  });
}

// ---------- Long-tail placement by directory dominance ----------
// For each dir, find which LLM subsystem dominates (count members from this dir).
const dirToSubCounts = new Map();
for (const v of verifiedSubs) {
  for (const id of v.memberIds) {
    const dir = dirname(idToRow.get(id).file_path);
    if (!dirToSubCounts.has(dir)) dirToSubCounts.set(dir, new Map());
    const m = dirToSubCounts.get(dir);
    m.set(v.name, (m.get(v.name) ?? 0) + 1);
  }
}
const dirDominator = new Map();
for (const [dir, counts] of dirToSubCounts) {
  let best = null,
    bestN = 0,
    total = 0;
  for (const [n, c] of counts) {
    total += c;
    if (c > bestN) {
      bestN = c;
      best = n;
    }
  }
  if (best && bestN >= 2 && bestN / total >= 0.5) dirDominator.set(dir, best);
}

// v3: also compute file-level dominator (for flat repos where dir is too coarse).
const fileToSubCounts = new Map();
for (const v of verifiedSubs) {
  for (const id of v.memberIds) {
    const f = idToRow.get(id).file_path;
    if (!fileToSubCounts.has(f)) fileToSubCounts.set(f, new Map());
    const m = fileToSubCounts.get(f);
    m.set(v.name, (m.get(v.name) ?? 0) + 1);
  }
}
const fileDominator = new Map();
for (const [f, counts] of fileToSubCounts) {
  let best = null,
    bestN = 0;
  for (const [n, c] of counts)
    if (c > bestN) {
      bestN = c;
      best = n;
    }
  if (best && bestN >= 1) fileDominator.set(f, best);
}

// v3: also try basename-token overlap with subsystem names for unplaced files.
const subNameTokens0 = new Map();
for (const v of verifiedSubs) subNameTokens0.set(v.name, new Set(tokenize(v.name)));

function basenameMatch(filePath) {
  const baseTokens = new Set(tokenize(basename(filePath).replace(/\.[a-z]+$/, "")));
  let bestSub = null,
    bestOverlap = 0;
  for (const [subName, toks] of subNameTokens0) {
    let overlap = 0;
    for (const t of baseTokens) if (toks.has(t)) overlap++;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestSub = subName;
    }
  }
  return bestOverlap >= 1 ? { sub: bestSub, overlap: bestOverlap } : null;
}

// Place each unassigned symbol:
//   1. dir-dominator (deep-tree repos)
//   2. file-dominator (flat repos where multiple subs share a dir)
//   3. file-basename token overlap with sub name (when file has no LLM members)
//   4. dir-fallback (true orphan)
let n_dirPlaced = 0,
  n_filePlaced = 0,
  n_basenamePlaced = 0;
const basenameFolds = []; // diagnostics
const fallbackSubs = new Map();
for (const r of rows) {
  if (assigned.has(r.id)) continue;
  const dir = dirname(r.file_path);
  const dirDom = dirDominator.get(dir);
  const fileDom = fileDominator.get(r.file_path);
  let target = null;
  if (dirDom) {
    target = dirDom;
    n_dirPlaced++;
  } else if (fileDom) {
    target = fileDom;
    n_filePlaced++;
  } else {
    const match = basenameMatch(r.file_path);
    if (match) {
      target = match.sub;
      n_basenamePlaced++;
      basenameFolds.push({ file: r.file_path, into: match.sub, overlap: match.overlap });
    }
  }
  if (target) {
    assigned.set(r.id, target);
    const sub = verifiedSubs.find((v) => v.name === target);
    sub.memberIds.push(r.id);
  } else {
    const fbName = `dir:${dir === "." ? "(root)" : dir}`;
    if (!fallbackSubs.has(fbName)) fallbackSubs.set(fbName, { memberIds: [] });
    fallbackSubs.get(fbName).memberIds.push(r.id);
    assigned.set(r.id, fbName);
  }
}
console.error(
  `placement: dir=${n_dirPlaced} file=${n_filePlaced} basename=${n_basenamePlaced} fallback=${[...fallbackSubs.values()].reduce((s, v) => s + v.memberIds.length, 0)}`
);

// Second pass: fold orphan dir-fallbacks into an LLM subsystem when path
// tokens overlap the subsystem name (e.g. `pkg/cmd/extension` → `extensions`).
const subNameTokens = new Map();
for (const v of verifiedSubs) subNameTokens.set(v.name, new Set(tokenize(v.name)));

const foldedFallback = [];
const foldedDirs = new Set();
for (const [fbName, v] of fallbackSubs) {
  const dirPath = fbName.replace("dir:", "");
  const dirTokens = new Set(tokenize(dirPath.replace(/\//g, "_")));
  let bestSub = null,
    bestOverlap = 0;
  for (const [subName, toks] of subNameTokens) {
    let overlap = 0;
    for (const t of dirTokens) if (toks.has(t)) overlap++;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestSub = subName;
    }
  }
  if (bestSub && bestOverlap >= 1) {
    const target = verifiedSubs.find((s) => s.name === bestSub);
    for (const id of v.memberIds) {
      target.memberIds.push(id);
      assigned.set(id, bestSub);
    }
    foldedFallback.push({
      from: dirPath,
      into: bestSub,
      n: v.memberIds.length,
      overlap: bestOverlap,
    });
    foldedDirs.add(fbName);
  }
}

const fallbackArr = [...fallbackSubs.entries()]
  .filter(([name, v]) => !foldedDirs.has(name) && v.memberIds.length >= 2)
  .map(([name, v]) => ({
    name,
    role: "long-tail-fallback",
    purpose: `Long-tail symbols in \`${name.replace("dir:", "")}\` not absorbed by any LLM subsystem.`,
    rationale: `${v.memberIds.length} symbols in this dir; no LLM subsystem dominated, no name-token overlap.`,
    memberIds: v.memberIds,
    hallucinated: [],
    source: "folder-fallback",
  }))
  .sort((a, b) => b.memberIds.length - a.memberIds.length);

const allSubs = [...verifiedSubs, ...fallbackArr];

// ---------- D topic enrichment ----------
const docFreq = new Map();
for (const r of rows) {
  const tokens = new Set(
    tokenize(r.name).concat(tokenize(basename(r.file_path).replace(/\.[a-z]+$/, "")))
  );
  for (const t of tokens) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
}
const N = rows.length;
const idf = (t) => Math.log(N / (docFreq.get(t) ?? 1));
function topicProfile(memberIds) {
  const score = new Map();
  for (const id of memberIds) {
    const r = idToRow.get(id);
    const bag = tokenize(r.name).concat(tokenize(basename(r.file_path).replace(/\.[a-z]+$/, "")));
    for (const t of new Set(bag)) score.set(t, (score.get(t) ?? 0) + idf(t));
  }
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([t]) => t);
}
for (const s of allSubs) s.topicProfile = topicProfile(s.memberIds);

// ---------- Cross-subsystem coupling ----------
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

// ---------- JSON output (for the /macro route) ----------
if (flags.json) {
  const payload = {
    generatedAt: Date.now(),
    repoPath: repoArg,
    totals: {
      symbols: rows.length,
      callEdges: callEdges.length,
      sampled: sample.length,
      llmPlaced: verifiedSubs.reduce((s, v) => s + new Set(v.memberIds).size, 0),
      fallbackPlaced: fallbackArr.reduce((s, v) => s + v.memberIds.length, 0),
      hallucinated: totalHallucinated,
      proposed: totalMembersProposed,
    },
    subsystems: allSubs.map((s) => ({
      name: s.name,
      role: s.role,
      purpose: s.purpose ?? "",
      rationale: s.rationale ?? "",
      source: s.source,
      topicProfile: s.topicProfile ?? [],
      memberIds: [...new Set(s.memberIds)],
      members: [...new Set(s.memberIds)]
        .map((id) => idToRow.get(id))
        .filter(Boolean)
        .sort((a, b) => b.pr - a.pr)
        .map((m) => ({
          id: m.id,
          name: m.name,
          fqName: m.fq_name,
          kind: m.kind,
          filePath: m.file_path,
          pr: m.pr,
        })),
    })),
    folds: foldedFallback,
    crossSub: {
      crossEdges,
      totalSubEdges,
      topBridges: [...bridgeCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([key, n]) => ({ pair: key, edges: n })),
    },
    runtimeMs: Date.now() - t0,
  };
  if (flags.out) writeFileSync(flags.out, JSON.stringify(payload, null, 2));
  else console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

// ---------- Markdown output ----------
const out = [];
out.push("# Spike F: hybrid (diverse-E + folder long-tail + topic enrichment)");
out.push("");
out.push(
  `_LLM partitions ${sample.length} sampled symbols; long tail placed by directory dominance; topic profile per subsystem._`
);
out.push("");

if (foldedFallback.length) {
  out.push(`## Folds (dir → subsystem via token overlap) — ${foldedFallback.length}`);
  out.push("");
  for (const f of foldedFallback.slice(0, 15)) {
    out.push(`- \`${f.from}\` (${f.n} symbols) → **${f.into}** (overlap=${f.overlap})`);
  }
  if (foldedFallback.length > 15) out.push(`_+${foldedFallback.length - 15} more folds_`);
  out.push("");
}

out.push(`## LLM subsystems (${verifiedSubs.length})`);
out.push("");
for (const v of verifiedSubs.sort((a, b) => b.memberIds.length - a.memberIds.length)) {
  const llmMembers = v.memberIds.filter((id) => sampledIds.has(id));
  const inheritedMembers = v.memberIds.filter((id) => !sampledIds.has(id));
  const conn = computeConnectivity(v.memberIds, adj);
  out.push(
    `### ${v.name} · ${v.memberIds.length} members (${llmMembers.length} llm + ${inheritedMembers.length} dir-inherited) · _${v.role}_`
  );
  out.push(`**topic profile:** ${v.topicProfile.join(", ") || "(none)"}`);
  out.push(`**purpose:** ${v.purpose}`);
  out.push(`**rationale:** ${v.rationale}`);
  out.push(`**connectivity:** ${conn.toFixed(0)}% of members connected to ≥1 sibling`);
  if (v.hallucinated.length)
    out.push(
      `**hallucinations:** ${v.hallucinated.length} (${v.hallucinated.slice(0, 2).join(", ")})`
    );
  out.push("**top members (by PR):**");
  const ms = v.memberIds.map((id) => idToRow.get(id)).sort((a, b) => b.pr - a.pr);
  for (const m of ms.slice(0, 5)) {
    out.push(`- \`${m.fq_name}\` (${m.file_path}) — pr=${m.pr.toFixed(4)}`);
  }
  if (ms.length > 5) out.push(`- _+${ms.length - 5} more_`);
  out.push("");
}

if (fallbackArr.length) {
  out.push(`## Long-tail dir-fallback subsystems (${fallbackArr.length})`);
  out.push("");
  for (const v of fallbackArr.slice(0, 15)) {
    out.push(`### ${v.name} · ${v.memberIds.length} members`);
    out.push(`**topic profile:** ${v.topicProfile.join(", ") || "(none)"}`);
    const ms = v.memberIds.map((id) => idToRow.get(id)).sort((a, b) => b.pr - a.pr);
    out.push("**top members:**");
    for (const m of ms.slice(0, 3)) {
      out.push(`- \`${m.fq_name}\` (${m.file_path})`);
    }
    out.push("");
  }
  if (fallbackArr.length > 15)
    out.push(`_+${fallbackArr.length - 15} more long-tail subsystems_\n`);
}

out.push("## Coverage");
out.push(
  `- LLM proposed members: ${totalMembersProposed}; hallucinated: ${totalHallucinated} (${totalMembersProposed ? ((totalHallucinated / totalMembersProposed) * 100).toFixed(1) : 0}%)`
);
out.push(`- Total filtered symbols: ${rows.length}`);
out.push(
  `- Placed in LLM subsystems: ${verifiedSubs.reduce((s, v) => s + v.memberIds.length, 0)} (${((verifiedSubs.reduce((s, v) => s + v.memberIds.length, 0) / rows.length) * 100).toFixed(1)}%)`
);
out.push(
  `- Placed in dir-fallback: ${fallbackArr.reduce((s, v) => s + v.memberIds.length, 0)} (${((fallbackArr.reduce((s, v) => s + v.memberIds.length, 0) / rows.length) * 100).toFixed(1)}%)`
);
out.push(`- Unplaced: ${rows.length - assigned.size}`);
out.push("");

out.push("## Cross-subsystem coupling");
out.push(
  `- cross-sub call edges: ${crossEdges} / ${totalSubEdges} (${totalSubEdges ? ((crossEdges / totalSubEdges) * 100).toFixed(1) : 0}%)`
);
const topBridges = [...bridgeCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
out.push("- top bridges:");
for (const [k, n] of topBridges) out.push(`  - \`${k}\`: ${n} edges`);
out.push("");

out.push("## Meta");
out.push(`- db: ${dbPath}`);
out.push(
  `- LLM sampled symbols: ${sample.length} (global=${TOP_K_GLOBAL}, per-file=${TOP_K_PER_FILE}, cap=${MAX_SAMPLE})`
);
out.push(`- skeleton edges: ${skeletonEdges.length}`);
out.push(`- runtime: ${Date.now() - t0}ms`);

console.log(out.join("\n"));

function computeConnectivity(memberIds, adj) {
  if (memberIds.length === 0) return 0;
  const set = new Set(memberIds);
  let n = 0;
  for (const id of memberIds) {
    for (const nb of adj.get(id) ?? []) {
      if (set.has(nb) && nb !== id) {
        n++;
        break;
      }
    }
  }
  return (n / memberIds.length) * 100;
}

function buildPrompt({ sample, skeletonEdges, filesList }) {
  const lines = [];
  lines.push("You are analyzing the architecture of a software repository.");
  lines.push("Group the listed symbols into 10-16 cohesive SUBSYSTEMS.");
  lines.push("");
  lines.push("Each subsystem MUST have one of these roles:");
  lines.push(
    "  - `plumbing`: utility/infra that everything depends on (config, http client, logging)"
  );
  lines.push(
    "  - `command-surface`: user-facing commands or API endpoints (one subsystem per related cluster)"
  );
  lines.push(
    "  - `adapter`: integration with an external system (DB, filesystem, network protocol)"
  );
  lines.push("  - `feature`: a feature area implementing a coherent capability");
  lines.push("  - `data`: schemas, models, types that other code reads/writes");
  lines.push("");
  lines.push(
    "Aim for a MIX of roles — if it's a CLI/tool repo, include `command-surface` subsystems even if those symbols have lower PageRank."
  );
  lines.push(
    "**Target: at least 70% of sampled symbols placed into a subsystem.** Add more (smaller) subsystems if needed for coverage."
  );
  lines.push("");
  lines.push("## Files (path → symbol count)");
  for (const [p, n] of filesList.slice(0, 60)) lines.push(`- ${p} (${n})`);
  if (filesList.length > 60) lines.push(`- ... +${filesList.length - 60} more files`);
  lines.push("");
  lines.push(`## Sampled symbols (${sample.length})`);
  for (const s of sample) {
    lines.push(`- \`${s.fq_name}\` (${s.kind}) @ ${s.file_path} [pr=${s.pr.toFixed(4)}]`);
  }
  lines.push("");
  lines.push(`## Skeleton call edges among sampled symbols (${skeletonEdges.length})`);
  const fqOf = (id) => idToRow.get(id)?.fq_name;
  for (const e of skeletonEdges.slice(0, 500)) {
    lines.push(`- ${fqOf(e.f)} → ${fqOf(e.t)}`);
  }
  if (skeletonEdges.length > 500) lines.push(`- ... +${skeletonEdges.length - 250} more`);
  lines.push("");
  lines.push("## Output");
  lines.push("Return ONLY a JSON array, no prose, no markdown fences.");
  lines.push(
    'Each element: { "name": string (kebab-case), "role": one of the roles above, "purpose": string (one sentence), "members": [fq_name strings — drawn from the sampled-symbols list; do not invent names], "rationale": string (cite specific symbols or edges that justify the grouping) }'
  );
  lines.push(
    "Every member fq_name MUST appear verbatim in the sampled symbols list above (use the backticked identifier)."
  );
  lines.push("It is OK to leave some symbols unassigned.");
  return lines.join("\n");
}
