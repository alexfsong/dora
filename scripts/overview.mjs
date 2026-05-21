#!/usr/bin/env node
// Prototype: emit a "where to start" overview for a dora-indexed repo.
// Reads <repo>/.dora/index.db and prints markdown. No LLM, no schema changes.
//
// Usage: node scripts/overview.mjs /path/to/repo [--max-paths=10] [--min-community=3]

import { DatabaseSync } from "node:sqlite";
import { resolve, dirname, relative } from "node:path";
import { existsSync } from "node:fs";

const args = process.argv.slice(2);
const flags = Object.fromEntries(
  args.filter((a) => a.startsWith("--")).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);
const repoArg = args.find((a) => !a.startsWith("--"));
if (!repoArg) {
  console.error("usage: node scripts/overview.mjs <repo-path> [--max-paths=N] [--min-community=N]");
  process.exit(1);
}

const repoRoot = resolve(repoArg);
const dbPath = resolve(repoRoot, ".dora/index.db");
if (!existsSync(dbPath)) {
  console.error(`no index at ${dbPath}. run \`dora index\` first.`);
  process.exit(1);
}

const MAX_PATHS = Number(flags["max-paths"] ?? 10);
const MIN_COMMUNITY = Number(flags["min-community"] ?? 3);
const MAX_DEPTH = Number(flags["max-depth"] ?? 5);
const EXCLUDE = (flags["exclude"] ?? "_examples/,_test.go").split(",").filter(Boolean);

const isExcluded = (path) => EXCLUDE.some((needle) => path.includes(needle));

const db = new DatabaseSync(dbPath, { readOnly: true });

// ---------- helpers ----------

const allSymbolsRaw = db
  .prepare(
    `SELECT s.id, s.name, s.fq_name, s.kind, s.start_line, s.end_line,
            f.path AS file_path, f.language,
            COALESCE(p.score, 0) AS pr,
            c.community_id AS community
     FROM symbols s
     JOIN files f ON f.id = s.file_id
     LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
     LEFT JOIN communities c ON c.symbol_id = s.id`,
  )
  .all();

const allSymbols = allSymbolsRaw.filter((s) => !isExcluded(s.file_path));
const excludedCount = allSymbolsRaw.length - allSymbols.length;

const symById = new Map(allSymbols.map((s) => [s.id, s]));

// outgoing/incoming edge maps (call edges only)
const outEdges = new Map();
const inEdges = new Map();
for (const e of db
  .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
  .all()) {
  if (!symById.has(e.f) || !symById.has(e.t)) continue; // skip if either side excluded
  if (!outEdges.has(e.f)) outEdges.set(e.f, []);
  outEdges.get(e.f).push(e.t);
  if (!inEdges.has(e.t)) inEdges.set(e.t, []);
  inEdges.get(e.t).push(e.f);
}

const entryPoints = db.prepare(`SELECT symbol_id, kind FROM entry_points`).all();

// ---------- 1. at-a-glance ----------

const meta = Object.fromEntries(db.prepare(`SELECT key, value FROM meta`).all().map((r) => [r.key, r.value]));
const fileStats = db
  .prepare(`SELECT language, COUNT(*) AS n, SUM(byte_size) AS bytes FROM files GROUP BY language ORDER BY n DESC`)
  .all();

let out = "";
out += `# Repo overview — \`${relative(process.cwd(), repoRoot) || repoRoot}\`\n\n`;
out += `> Generated from \`${relative(repoRoot, dbPath)}\`. ${allSymbols.length} symbols, ${outEdges.size} symbols with outgoing calls.\n\n`;

out += `## At a glance\n\n`;
out += `| Lang | Files | KB |\n|---|---:|---:|\n`;
for (const s of fileStats) out += `| ${s.language} | ${s.n} | ${(s.bytes / 1024).toFixed(1)} |\n`;
out += `\n`;

// ---------- 2. communities ----------

// group symbols by community, compute label = top-3 PR symbol names + dominant directory
const byCommunity = new Map();
for (const s of allSymbols) {
  if (s.community == null) continue;
  if (!byCommunity.has(s.community)) byCommunity.set(s.community, []);
  byCommunity.get(s.community).push(s);
}

const labeled = [];
for (const [cid, syms] of byCommunity) {
  if (syms.length < MIN_COMMUNITY) continue;
  syms.sort((a, b) => b.pr - a.pr);
  const top = syms.slice(0, 3);
  // dominant directory
  const dirCount = new Map();
  for (const s of syms) {
    const dir = dirname(s.file_path);
    dirCount.set(dir, (dirCount.get(dir) ?? 0) + 1);
  }
  const dominantDir = [...dirCount].sort((a, b) => b[1] - a[1])[0][0];
  const totalPr = syms.reduce((a, b) => a + b.pr, 0);
  labeled.push({
    id: cid,
    size: syms.length,
    totalPr,
    dominantDir,
    top,
    syms,
  });
}
labeled.sort((a, b) => b.totalPr - a.totalPr);

out += `## Subsystems (Louvain communities, ≥${MIN_COMMUNITY} symbols, top ${Math.min(labeled.length, 10)})\n\n`;
for (const c of labeled.slice(0, 10)) {
  const label = c.top.map((s) => `\`${s.name}\``).join(" · ");
  out += `### ${c.dominantDir || "."} — ${label}\n`;
  out += `${c.size} symbols, importance ${(c.totalPr * 100).toFixed(1)}.  \n`;
  out += `Notable: ${c.top.map((s) => `\`${s.fq_name}\` (${s.file_path}:${s.start_line})`).join(", ")}\n\n`;
}

// ---------- 3. API surface ----------
// Heuristic: Go-exported (capital first letter) symbol AND no in-package callers.
// Same package = same directory.
function dirOf(s) {
  return dirname(s.file_path);
}
const apiSurface = [];
for (const s of allSymbols) {
  if (!/^[A-Z]/.test(s.name)) continue;
  if (s.kind !== "function" && s.kind !== "method") continue;
  const callers = inEdges.get(s.id) ?? [];
  const inPkg = callers.some((cid) => {
    const c = symById.get(cid);
    return c && dirOf(c) === dirOf(s);
  });
  if (inPkg) continue;
  apiSurface.push(s);
}
apiSurface.sort((a, b) => b.pr - a.pr);

out += `## Public API surface (exported, no in-package caller)\n\n`;
out += `_${apiSurface.length} symbols. Top 20 by importance:_\n\n`;
out += `| Symbol | Kind | File |\n|---|---|---|\n`;
for (const s of apiSurface.slice(0, 20)) {
  out += `| \`${s.fq_name}\` | ${s.kind} | ${s.file_path}:${s.start_line} |\n`;
}
out += `\n`;

// ---------- 4. hot paths ----------
// Start from entry points and graph-roots, BFS, score path by product of PR.
// To keep readable, take top-K starting symbols by PR, walk depth MAX_DEPTH.

// seeds: prefer API-surface symbols (real entry into the library), then entry_points.
const apiIds = new Set(apiSurface.map((s) => s.id));
const seedSyms = [...apiSurface].sort((a, b) => b.pr - a.pr);
for (const e of entryPoints) if (symById.has(e.symbol_id) && !apiIds.has(e.symbol_id)) seedSyms.push(symById.get(e.symbol_id));

const paths = [];
for (const seed of seedSyms.slice(0, 30)) {
  // greedy descent: prefer highest-PR next node, dedupe by NAME (inferred edges create
  // same-name cycles like Write→Write across files). Prefer cross-directory edges.
  let cur = seed;
  const chain = [cur];
  const seenNames = new Set([cur.name]);
  for (let d = 0; d < MAX_DEPTH; d++) {
    const outs = (outEdges.get(cur.id) ?? [])
      .map((id) => symById.get(id))
      .filter((s) => s && !seenNames.has(s.name));
    if (outs.length === 0) break;
    // rank: prefer cross-dir edge, then PR
    const curDir = dirname(cur.file_path);
    outs.sort((a, b) => {
      const ax = dirname(a.file_path) !== curDir ? 1 : 0;
      const bx = dirname(b.file_path) !== curDir ? 1 : 0;
      if (ax !== bx) return bx - ax;
      return b.pr - a.pr;
    });
    cur = outs[0];
    seenNames.add(cur.name);
    chain.push(cur);
  }
  if (chain.length < 2) continue;
  const score = chain.reduce((a, b) => a + b.pr, 0);
  paths.push({ chain, score });
}
// dedupe by stringified chain
const seenSig = new Set();
const uniqPaths = [];
for (const p of paths.sort((a, b) => b.score - a.score)) {
  const sig = p.chain.map((s) => s.name).join("→");
  if (seenSig.has(sig)) continue;
  seenSig.add(sig);
  uniqPaths.push(p);
}
paths.length = 0;
paths.push(...uniqPaths);

out += `## Hot call paths (top ${MAX_PATHS})\n\n`;
out += `_Greedy walk from importance-ranked entry points / graph roots, depth ≤ ${MAX_DEPTH}._\n\n`;
for (const p of paths.slice(0, MAX_PATHS)) {
  const arrow = p.chain.map((s) => `\`${s.name}\``).join(" → ");
  const detail = `${p.chain[0].file_path}:${p.chain[0].start_line}`;
  out += `- ${arrow}  \n  _seed at ${detail}_\n`;
}
out += `\n`;

// ---------- 5. tour seed (read-it-in-this-order) ----------
// Pick top 1 symbol per top-N communities, sequenced by topo of cross-community calls.
out += `## Read-in-this-order seed\n\n`;
out += `_Top API-surface symbol from each of the largest subsystems._\n\n`;
const tour = [];
const tourCommunitiesSeen = new Set();
for (const s of apiSurface) {
  if (s.community == null || tourCommunitiesSeen.has(s.community)) continue;
  tourCommunitiesSeen.add(s.community);
  tour.push(s);
  if (tour.length >= 8) break;
}
for (let i = 0; i < tour.length; i++) {
  const s = tour[i];
  out += `${i + 1}. \`${s.fq_name}\` — ${s.file_path}:${s.start_line}\n`;
}
out += `\n`;

console.log(out);
db.close();
