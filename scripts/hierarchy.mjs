#!/usr/bin/env node
// Prototype: surface multi-resolution Louvain hierarchy on an existing dora index.
// Reads <repo>/.dora/index.db, re-runs Louvain at L1/L2/L3 resolutions (with optional
// dir + name-pattern signal boosts), prints a nested markdown tree.
//
// Goal: judge whether multi-resolution clustering produces a USEFUL hierarchy before
// touching schema. Iterate `--resolutions` and `--weights` against output legibility.
//
// Usage:
//   node scripts/hierarchy.mjs /path/to/repo
//   node scripts/hierarchy.mjs /path/to/repo --resolutions=0.3,1.0,3.0
//   node scripts/hierarchy.mjs /path/to/repo --signals=call,dir,name
//   node scripts/hierarchy.mjs /path/to/repo --exclude=_examples/,_test.go

import { DatabaseSync } from "node:sqlite";
import { resolve, dirname, basename } from "node:path";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { buildGraph, louvain, folderHierarchyPrior } from "../core/dist/graph/index.js";

const args = process.argv.slice(2);
const flags = Object.fromEntries(
  args
    .filter((a) => a.startsWith("--"))
    .map((a) => {
      const [k, v] = a.replace(/^--/, "").split("=");
      return [k, v ?? "true"];
    })
);
const repoArg = args.find((a) => !a.startsWith("--"));
if (!repoArg) {
  console.error(
    "usage: node scripts/hierarchy.mjs <repo-path> [--resolutions=0.3,1.0,3.0] [--signals=call,dir,name] [--exclude=...]"
  );
  process.exit(1);
}

const repoRoot = resolve(repoArg);
const dbPath = resolve(repoRoot, ".dora/index.db");
if (!existsSync(dbPath)) {
  console.error(`no index at ${dbPath}. run \`dora index\` first.`);
  process.exit(1);
}

const RESOLUTIONS = (flags.resolutions ?? "0.3,1.0,3.0").split(",").map(Number);
const SIGNALS = new Set((flags.signals ?? "call,dir,name").split(","));
const EXCLUDE = (flags.exclude ?? "_examples/,_test.go").split(",").filter(Boolean);
const MIN_MEMBERS = Number(flags["min-members"] ?? 2);
const NAME_PATTERNS = [
  "Handler",
  "Service",
  "Repository",
  "Controller",
  "Router",
  "Mux",
  "Tree",
  "Node",
  "Writer",
  "Reader",
  "Encoder",
  "Decoder",
  "Manager",
  "Builder",
  "Factory",
  "Client",
  "Server",
  "Middleware",
];

const isExcluded = (path) => EXCLUDE.some((needle) => path.includes(needle));

const db = new DatabaseSync(dbPath, { readOnly: true });

// ---------- load symbols ----------
const allSymbolsRaw = db
  .prepare(
    `SELECT s.id, s.name, s.fq_name, s.kind,
            s.start_line, s.end_line,
            f.path AS file_path,
            COALESCE(p.score, 0) AS pr
       FROM symbols s
       JOIN files f ON f.id = s.file_id
       LEFT JOIN pagerank_scores p ON p.symbol_id = s.id`
  )
  .all();

const allSymbols = allSymbolsRaw.filter((s) => !isExcluded(s.file_path));
const symById = new Map(allSymbols.map((s) => [s.id, s]));
const nodeIds = [...symById.keys()];

console.error(
  `loaded ${allSymbols.length} symbols (${allSymbolsRaw.length - allSymbols.length} excluded)`
);

// ---------- build weighted edges ----------
const edges = [];

// 1. call edges (weight 1.0)
if (SIGNALS.has("call")) {
  const rows = db
    .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
    .all();
  let kept = 0;
  for (const e of rows) {
    if (!symById.has(e.f) || !symById.has(e.t) || e.f === e.t) continue;
    edges.push({ from: e.f, to: e.t, kind: "call", weight: 1.0 });
    kept++;
  }
  console.error(`call edges: ${kept}`);
}

// 2. dir-coloc edges (weight 0.15 per pair, only among top-PR symbols per dir, to avoid N^2)
if (SIGNALS.has("dir")) {
  const byDir = new Map();
  for (const s of allSymbols) {
    const d = dirname(s.file_path);
    if (!byDir.has(d)) byDir.set(d, []);
    byDir.get(d).push(s);
  }
  let added = 0;
  for (const [, syms] of byDir) {
    if (syms.length < 2) continue;
    // Cap: top 12 symbols per dir, pairwise — keeps edge count manageable.
    syms.sort((a, b) => b.pr - a.pr);
    const top = syms.slice(0, 12);
    for (let i = 0; i < top.length; i++) {
      for (let j = i + 1; j < top.length; j++) {
        edges.push({ from: top[i].id, to: top[j].id, kind: "dir-coloc", weight: 0.15 });
        added++;
      }
    }
  }
  console.error(`dir-coloc edges (capped): ${added}`);
}

// 3. name-pattern edges (weight 0.1 per pair sharing a known suffix)
if (SIGNALS.has("name")) {
  const buckets = new Map();
  for (const s of allSymbols) {
    for (const pat of NAME_PATTERNS) {
      if (s.name.endsWith(pat) && s.name !== pat) {
        if (!buckets.has(pat)) buckets.set(pat, []);
        buckets.get(pat).push(s);
        break;
      }
    }
  }
  let added = 0;
  for (const [, syms] of buckets) {
    if (syms.length < 2) continue;
    syms.sort((a, b) => b.pr - a.pr);
    const top = syms.slice(0, 10);
    for (let i = 0; i < top.length; i++) {
      for (let j = i + 1; j < top.length; j++) {
        edges.push({ from: top[i].id, to: top[j].id, kind: "name-pat", weight: 0.1 });
        added++;
      }
    }
  }
  console.error(`name-pat edges (capped): ${added}`);
}

console.error(`total edges fed to louvain: ${edges.length}`);

// ---------- multi-phase Louvain (true dendrogram) ----------
// Phase 1: run louvain on current graph -> get partition
// Phase 2: contract each community into a super-node; edges between super-nodes
//          are summed; intra-community edges become self-loops.
// Repeat until no merges happen. Each iteration produces a COARSER level.

function contract(graph, partition) {
  // partition: Map<NodeId, communityIdx>
  // Build super-graph: one node per distinct community.
  // Track: superNode -> Set<originalNodeId> mapping (for back-projection later).
  const comm2super = new Map();
  let nextId = 0;
  for (const c of partition.values()) {
    if (!comm2super.has(c)) comm2super.set(c, nextId++);
  }
  const superNodes = [...comm2super.values()];
  const superEdgeMap = new Map(); // "from-to" -> weight
  const keyOf = (a, b) => (a <= b ? `${a}|${b}` : `${b}|${a}`);

  for (const n of graph.nodes) {
    const sa = comm2super.get(partition.get(n));
    for (const e of graph.outEdges.get(n) ?? []) {
      const sb = comm2super.get(partition.get(e.to));
      const k = keyOf(sa, sb);
      superEdgeMap.set(k, (superEdgeMap.get(k) ?? 0) + (e.weight ?? 1));
    }
  }
  const superEdges = [];
  for (const [k, w] of superEdgeMap) {
    const [aStr, bStr] = k.split("|");
    const a = Number(aStr),
      b = Number(bStr);
    // Halve because graph.outEdges already double-counts undirected edges across nodes;
    // but louvain symmetrizes internally — keep raw weights, it's fine.
    if (a === b) {
      superEdges.push({ from: a, to: b, kind: "self", weight: w });
    } else {
      superEdges.push({ from: a, to: b, kind: "agg", weight: w });
    }
  }
  return { graph: buildGraph(superNodes, superEdges), comm2super };
}

const baseGraph = buildGraph(nodeIds, edges);

// folder prior helps the first phase: symbols in the same directory start co-clustered.
const filePathMap = new Map(allSymbols.map((s) => [s.id, s.file_path]));
const folderPrior = folderHierarchyPrior(filePathMap, 2);

const phases = []; // each entry: { partition: Map<originalNodeId, communityIdx>, comm2super }
let currentGraph = baseGraph;
let currentToOriginal = new Map(nodeIds.map((n) => [n, [n]])); // current node -> list of original symbol ids
let initialAssignment = folderPrior;

// Resolution schedule: drop by half each phase to encourage coarser merging.
// Phase 0 finds the natural fine partition; later phases force progressively bigger clusters.
const RESOLUTION_DECAY = Number(flags["res-decay"] ?? 0.5);
let phaseResolution = 1.0;

for (let phaseIdx = 0; phaseIdx < 10; phaseIdx++) {
  const part = louvain(currentGraph, {
    resolution: phaseResolution,
    initialAssignment,
    edgeWeight: (e) => e.weight ?? 1,
  });
  initialAssignment = undefined; // only use folder prior at phase 0

  const distinct = new Set(part.values()).size;
  // Project partition back to original symbol ids
  const origPartition = new Map();
  for (const [curNode, comm] of part) {
    for (const origId of currentToOriginal.get(curNode) ?? []) {
      origPartition.set(origId, comm);
    }
  }
  phases.push({
    phase: phaseIdx,
    resolution: phaseResolution,
    partition: origPartition,
    distinct,
    currentNodes: currentGraph.nodes.length,
  });

  if (distinct === 1) break; // collapsed
  if (distinct === currentGraph.nodes.length && phaseIdx > 0) break; // no merges and we're past phase 0 — give up

  // Contract and prepare next iteration
  const { graph: nextGraph, comm2super } = contract(currentGraph, part);
  const nextToOriginal = new Map();
  for (const curNode of currentGraph.nodes) {
    const supId = comm2super.get(part.get(curNode));
    if (!nextToOriginal.has(supId)) nextToOriginal.set(supId, []);
    nextToOriginal.get(supId).push(...(currentToOriginal.get(curNode) ?? []));
  }
  currentGraph = nextGraph;
  currentToOriginal = nextToOriginal;
  phaseResolution *= RESOLUTION_DECAY;
}

console.error(`phases produced: ${phases.length}`);
for (const p of phases) {
  console.error(
    `  phase ${p.phase}: ${p.distinct} communities (from ${p.currentNodes} super-nodes, res=${p.resolution.toFixed(3)})`
  );
}

// Pick levels: phases[0] is finest (most clusters); last phase is coarsest.
// L3 = finest, L1 = coarsest, L2 = middle.
const L3level = phases[0];
const L1level = phases[phases.length - 1];
const L2level = phases[Math.floor(phases.length / 2)] ?? L1level;

const levels = [
  {
    resolution: `phase ${L1level.phase} (coarse, res=${L1level.resolution.toFixed(3)})`,
    partition: L1level.partition,
  },
  {
    resolution: `phase ${L2level.phase} (mid, res=${L2level.resolution.toFixed(3)})`,
    partition: L2level.partition,
  },
  {
    resolution: `phase ${L3level.phase} (fine, res=${L3level.resolution.toFixed(3)})`,
    partition: L3level.partition,
  },
];

// ---------- assemble nested hierarchy ----------
// For each symbol, record its (L1, L2, L3) coordinates.
// Group L3 -> L2 -> L1 by membership majority (each L3 cluster's modal L2 is its parent).

function clusterById(partition) {
  const groups = new Map();
  for (const [nodeId, cid] of partition) {
    if (!groups.has(cid)) groups.set(cid, []);
    groups.get(cid).push(nodeId);
  }
  return groups;
}

function stableId(memberIds, resolution) {
  const fqNames = memberIds
    .map((id) => symById.get(id)?.fq_name)
    .filter(Boolean)
    .sort();
  const h = createHash("sha256")
    .update(`v1|res=${resolution}|${fqNames.join("\n")}`)
    .digest("hex")
    .slice(0, 10);
  return `c-r${resolution}-${h}`;
}

function dominantDir(memberIds) {
  const counts = new Map();
  for (const id of memberIds) {
    const d = dirname(symById.get(id).file_path);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ".";
}

function topMembers(memberIds, n = 5) {
  return memberIds
    .map((id) => symById.get(id))
    .sort((a, b) => b.pr - a.pr)
    .slice(0, n);
}

function summarizeFiles(memberIds, n = 4) {
  const set = new Set(memberIds.map((id) => symById.get(id).file_path));
  return [...set].slice(0, n).map((p) => basename(p));
}

// L1 clusters (coarsest, lowest resolution)
const L1 = clusterById(levels[0].partition);
const L2 = clusterById(levels[1].partition);
const L3 = clusterById(levels[2].partition);

// Map each L2 cluster to its parent L1 by modal vote
function parentByVote(child, parentPartition) {
  const votes = new Map();
  for (const id of child) {
    const p = parentPartition.get(id);
    votes.set(p, (votes.get(p) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0][0];
}

const L2parents = new Map();
for (const [cid, members] of L2) {
  L2parents.set(cid, parentByVote(members, levels[0].partition));
}
const L3parents = new Map();
for (const [cid, members] of L3) {
  L3parents.set(cid, parentByVote(members, levels[1].partition));
}

// Group L2 by L1 parent, L3 by L2 parent
const L2byL1 = new Map();
for (const [cid] of L2) {
  const p = L2parents.get(cid);
  if (!L2byL1.has(p)) L2byL1.set(p, []);
  L2byL1.get(p).push(cid);
}
const L3byL2 = new Map();
for (const [cid] of L3) {
  const p = L3parents.get(cid);
  if (!L3byL2.has(p)) L3byL2.set(p, []);
  L3byL2.get(p).push(cid);
}

// Sort L1 clusters by total PageRank (importance)
function totalPr(memberIds) {
  return memberIds.reduce((a, id) => a + (symById.get(id)?.pr ?? 0), 0);
}
const L1sorted = [...L1].sort(([, a], [, b]) => totalPr(b) - totalPr(a));

// ---------- semantic tagging of L3 clusters ----------
// For each fine cluster, derive a deterministic tag from:
//  1. dominant file basename (strip ext) — e.g. "compress" from compress.go
//  2. dominant shared name pattern suffix — e.g. "Writer" if 3+ members end in Writer
//  3. fallback to dominant directory
// Tag carries REFERENCES (which symbols supplied the signal) so it's auditable.

function tagForCluster(members) {
  // file basename frequencies
  const fileCounts = new Map();
  for (const id of members) {
    const fp = symById.get(id).file_path;
    const base = basename(fp).replace(/\.[^.]+$/, ""); // strip extension
    fileCounts.set(base, (fileCounts.get(base) ?? 0) + 1);
  }
  const topFile = [...fileCounts].sort((a, b) => b[1] - a[1])[0];

  // name pattern frequencies (use NAME_PATTERNS suffixes, also detect *er endings: Writer, Reader, etc.)
  const patternCounts = new Map();
  const patternEvidence = new Map();
  for (const id of members) {
    const name = symById.get(id).name;
    for (const pat of NAME_PATTERNS) {
      if (name.endsWith(pat) && name !== pat) {
        patternCounts.set(pat, (patternCounts.get(pat) ?? 0) + 1);
        if (!patternEvidence.has(pat)) patternEvidence.set(pat, []);
        patternEvidence.get(pat).push(symById.get(id));
        break;
      }
    }
  }
  const topPattern = [...patternCounts].sort((a, b) => b[1] - a[1])[0];

  // dir as fallback
  const dir = dominantDir(members);

  // Choose tag: prefer pattern if it covers >=30% of members and has >=3 occurrences
  // else prefer file if a single file dominates (>=50% of members and >=3)
  // else use dir
  if (topPattern && topPattern[1] >= 3 && topPattern[1] / members.length >= 0.3) {
    return {
      tag: topPattern[0].toLowerCase(),
      kind: "name-pattern",
      evidence: patternEvidence.get(topPattern[0]).slice(0, 5),
      rationale: `${topPattern[1]}/${members.length} members end in \`${topPattern[0]}\``,
    };
  }
  if (topFile && topFile[1] >= 3 && topFile[1] / members.length >= 0.5) {
    const evid = members
      .map((id) => symById.get(id))
      .filter((s) => basename(s.file_path).startsWith(topFile[0]))
      .slice(0, 5);
    return {
      tag: topFile[0],
      kind: "file",
      evidence: evid,
      rationale: `${topFile[1]}/${members.length} members live in \`${topFile[0]}.*\``,
    };
  }
  return {
    tag: dir === "." ? "(root)" : dir,
    kind: "dir",
    evidence: members.slice(0, 5).map((id) => symById.get(id)),
    rationale: `dominant directory \`${dir}\``,
  };
}

// Tag every L3 cluster (= our finest level, the 22 for chi)
const clusterTags = new Map();
for (const [cid, members] of L3) {
  if (members.length >= MIN_MEMBERS) clusterTags.set(cid, tagForCluster(members));
}

// Merge L3 clusters sharing the same tag into semantic groups
const semanticGroups = new Map(); // tag -> { clusters: [cid], totalSize, totalPr, evidence: [], kind }
for (const [cid, info] of clusterTags) {
  if (!semanticGroups.has(info.tag)) {
    semanticGroups.set(info.tag, {
      tag: info.tag,
      kind: info.kind,
      clusters: [],
      totalSize: 0,
      totalPr: 0,
      evidence: [],
    });
  }
  const g = semanticGroups.get(info.tag);
  g.clusters.push(cid);
  g.totalSize += L3.get(cid).length;
  g.totalPr += totalPr(L3.get(cid));
  for (const ev of info.evidence) {
    if (!g.evidence.find((x) => x.id === ev.id)) g.evidence.push(ev);
  }
}

const semanticGroupsSorted = [...semanticGroups.values()].sort((a, b) => b.totalPr - a.totalPr);

// ---------- recommended reading order: distance from public API ----------
// Public API set: uppercase-first names, function/method kind, no in-package caller.
function isPublicAPI(s) {
  if (!s) return false;
  if (s.kind !== "function" && s.kind !== "method") return false;
  if (!/^[A-Z]/.test(s.name)) return false;
  return true; // we don't re-check in-package callers here; close enough for ranking
}

// BFS over outEdges (we already filtered to call edges via the `edges` array).
const adjOut = new Map();
for (const e of edges) {
  if (e.kind !== "call") continue;
  if (!adjOut.has(e.from)) adjOut.set(e.from, []);
  adjOut.get(e.from).push(e.to);
}

const publicSeeds = allSymbols.filter(isPublicAPI).map((s) => s.id);
const distance = new Map();
const queue = [];
for (const id of publicSeeds) {
  distance.set(id, 0);
  queue.push(id);
}
while (queue.length) {
  const cur = queue.shift();
  const d = distance.get(cur);
  for (const next of adjOut.get(cur) ?? []) {
    if (!distance.has(next)) {
      distance.set(next, d + 1);
      queue.push(next);
    }
  }
}

// Per cluster: min distance among members (smaller = closer to where readers start)
function clusterDistance(members) {
  let min = Infinity;
  for (const id of members) {
    const d = distance.get(id);
    if (d != null && d < min) min = d;
  }
  return min === Infinity ? 999 : min;
}

const readingOrder = [...L3]
  .filter(([, m]) => m.length >= MIN_MEMBERS)
  .map(([cid, m]) => ({
    cid,
    members: m,
    dist: clusterDistance(m),
    pr: totalPr(m),
    tag: clusterTags.get(cid),
    topSym: topMembers(m, 1)[0],
  }))
  .sort((a, b) => {
    if (a.dist !== b.dist) return a.dist - b.dist; // closer to public API first
    return b.pr - a.pr; // tie-break by importance
  });

// ---------- render ----------
let out = "";
out += `# Hierarchy preview — ${repoRoot}\n\n`;
out += `Resolutions: ${RESOLUTIONS.join(" / ")} (L1=coarse → L3=fine).  \n`;
out += `Signals: ${[...SIGNALS].join(", ")}.  \n`;
out += `Edges in clustering input: ${edges.length}.\n\n`;
out += `**Counts**: L1=${L1.size}, L2=${L2.size}, L3=${L3.size} · ${semanticGroupsSorted.length} semantic groups.\n\n`;

// ---- Start here: recommended reading order ----
out += `## Start here — recommended reading order\n\n`;
out += `Ranked by *distance from public API* (BFS over call edges from exported entry points). `;
out += `Distance 0 = part of the API itself; higher = deeper internals.\n\n`;
out += `| # | Start with | Subsystem (tag) | Dist | Members | Rationale |\n`;
out += `|---|---|---|---|---|---|\n`;
for (let i = 0; i < Math.min(8, readingOrder.length); i++) {
  const r = readingOrder[i];
  const top = r.topSym;
  const ref = top ? `\`${top.fq_name}\` (${top.file_path}:${top.start_line})` : "?";
  const tagStr = r.tag ? `\`${r.tag.tag}\`` : "—";
  const ratStr = r.tag ? r.tag.rationale : "";
  out += `| ${i + 1} | ${ref} | ${tagStr} | ${r.dist === 999 ? "∞" : r.dist} | ${r.members.length} | ${ratStr} |\n`;
}
out += `\n`;

// ---- Semantic groups ----
out += `## Semantic groups\n\n`;
out += `L3 clusters merged by shared deterministic tag (name pattern, file basename, or directory). `;
out += `Evidence is the symbols that supplied the tag — every group is auditable.\n\n`;
for (const g of semanticGroupsSorted.slice(0, 10)) {
  out += `### \`${g.tag}\` — ${g.kind}\n`;
  out += `${g.clusters.length} clusters · ${g.totalSize} symbols · importance ${(g.totalPr * 100).toFixed(1)}  \n`;
  out += `**Evidence**: ${g.evidence
    .slice(0, 5)
    .map((s) => `\`${s.name}\` (${s.file_path}:${s.start_line})`)
    .join(", ")}\n\n`;
}
out += `---\n\n`;
out += `## All structural clusters (L3 — what Louvain found)\n\n`;

let l1idx = 0;
for (const [l1cid, l1members] of L1sorted) {
  if (l1members.length < MIN_MEMBERS) continue;
  l1idx++;
  const l1id = stableId(l1members, RESOLUTIONS[0]);
  const l1dir = dominantDir(l1members);
  const l1top = topMembers(l1members, 3);
  const l1files = summarizeFiles(l1members, 4);
  out += `## L1.${l1idx}  \`${l1id}\`\n`;
  out += `**Directory**: \`${l1dir === "." ? "(root)" : l1dir}\`  \n`;
  out += `**Size**: ${l1members.length} symbols · importance ${(totalPr(l1members) * 100).toFixed(1)}  \n`;
  out += `**Files**: ${l1files.join(", ")}  \n`;
  out += `**Top symbols**: ${l1top.map((s) => `\`${s.name}\``).join(" · ")}\n\n`;

  const childL2s = (L2byL1.get(l1cid) ?? [])
    .map((c) => ({ cid: c, members: L2.get(c) }))
    .filter((c) => c.members.length >= MIN_MEMBERS)
    .sort((a, b) => totalPr(b.members) - totalPr(a.members));

  for (let i = 0; i < childL2s.length; i++) {
    const { cid: l2cid, members: l2members } = childL2s[i];
    const l2dir = dominantDir(l2members);
    const l2top = topMembers(l2members, 4);
    out += `### L2.${l1idx}.${i + 1} — ${l2top.map((s) => `\`${s.name}\``).join(" · ")}\n`;
    out += `${l2members.length} sym · \`${l2dir === "." ? "(root)" : l2dir}\` · importance ${(totalPr(l2members) * 100).toFixed(1)}\n\n`;

    const childL3s = (L3byL2.get(l2cid) ?? [])
      .map((c) => ({ cid: c, members: L3.get(c) }))
      .filter((c) => c.members.length >= MIN_MEMBERS)
      .sort((a, b) => totalPr(b.members) - totalPr(a.members))
      .slice(0, 6); // cap L3 children per L2 to keep readable

    if (childL3s.length > 0) {
      for (let j = 0; j < childL3s.length; j++) {
        const { members: l3members } = childL3s[j];
        const l3top = topMembers(l3members, 3);
        out += `- L3.${j + 1} (${l3members.length}): ${l3top.map((s) => `\`${s.name}\``).join(" · ")}\n`;
      }
      out += `\n`;
    }
  }
  out += `\n`;
}

// ---------- diagnostic: cluster-level call connectivity ----------
// For the finest meaningful partition (L3), count cross-cluster call edges.
// This shows whether macro grouping has structural backing or is forced.
const finePartition = L3level.partition;
const clusterCalls = new Map(); // "a|b" -> count, a<=b
const clusterSymCount = new Map();
for (const [, c] of finePartition) {
  clusterSymCount.set(c, (clusterSymCount.get(c) ?? 0) + 1);
}
const callRows = db
  .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
  .all();
let crossEdges = 0;
let intraEdges = 0;
for (const e of callRows) {
  const ca = finePartition.get(e.f);
  const cb = finePartition.get(e.t);
  if (ca == null || cb == null) continue;
  if (ca === cb) intraEdges++;
  else {
    crossEdges++;
    const k = ca <= cb ? `${ca}|${cb}` : `${cb}|${ca}`;
    clusterCalls.set(k, (clusterCalls.get(k) ?? 0) + 1);
  }
}
out += `---\n\n## Diagnostic: cluster connectivity\n\n`;
out += `Call edges: ${intraEdges} intra-cluster, ${crossEdges} cross-cluster.\n`;
out += `Modularity ratio (intra / total): ${(intraEdges / (intraEdges + crossEdges)).toFixed(2)} — higher = more modular = harder to find macro groups.\n\n`;

const topCrossPairs = [...clusterCalls.entries()]
  .map(([k, n]) => {
    const [a, b] = k.split("|").map(Number);
    return { a, b, n };
  })
  .sort((x, y) => y.n - x.n)
  .slice(0, 10);

if (topCrossPairs.length) {
  out += `### Strongest inter-cluster bridges (top 10)\n\n`;
  out += `These pairs are candidates to merge into a single macro cluster:\n\n`;
  // Build name lookup per cluster
  const clusterTopSym = new Map();
  for (const [cid, members] of L3) {
    clusterTopSym.set(cid, topMembers(members, 1)[0]?.name ?? `#${cid}`);
  }
  for (const p of topCrossPairs) {
    const an = clusterTopSym.get(p.a);
    const bn = clusterTopSym.get(p.b);
    out += `- \`${an}\` cluster ↔ \`${bn}\` cluster: ${p.n} call edges between them\n`;
  }
  out += `\n`;
}

console.log(out);
db.close();
