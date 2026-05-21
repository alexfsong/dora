import type { FastifyInstance } from "fastify";
import type { ServerContext } from "../types.js";
import { dirname } from "node:path";

interface OverviewSymbol {
  id: number;
  name: string;
  fqName: string;
  kind: string;
  filePath: string;
  startLine: number;
  endLine: number;
  pr: number;
  community: number | null;
}

interface Subsystem {
  id: number;
  size: number;
  totalPr: number;
  dominantDir: string;
  label: string;
  top: OverviewSymbol[];
}

interface HotPath {
  chain: OverviewSymbol[];
  score: number;
}

export interface OverviewResponse {
  generatedAt: number;
  filtered: { excluded: number; kept: number };
  subsystems: Subsystem[];
  apiSurface: OverviewSymbol[];
  hotPaths: HotPath[];
  tour: OverviewSymbol[];
}

const DEFAULT_EXCLUDES = ["_examples/", "_test.go", "/test/", "/tests/", "__tests__"];

export function registerOverviewRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Querystring: { exclude?: string; minCommunity?: string; maxDepth?: string } }>(
    "/overview",
    async (req) => {
      const excludeList = req.query.exclude
        ? req.query.exclude.split(",").filter(Boolean)
        : DEFAULT_EXCLUDES;
      const minCommunity = Math.max(Number(req.query.minCommunity ?? 3), 1);
      const maxDepth = Math.min(Math.max(Number(req.query.maxDepth ?? 5), 1), 10);

      const isExcluded = (path: string): boolean =>
        excludeList.some((needle) => path.includes(needle));

      const rawSymbols = ctx.db
        .prepare(
          `SELECT s.id, s.name, s.fq_name AS fqName, s.kind,
                  s.start_line AS startLine, s.end_line AS endLine,
                  f.path AS filePath,
                  COALESCE(p.score, 0) AS pr,
                  c.community_id AS community
             FROM symbols s
             JOIN files f ON f.id = s.file_id
             LEFT JOIN pagerank_scores p ON p.symbol_id = s.id
             LEFT JOIN communities c ON c.symbol_id = s.id`,
        )
        .all() as unknown as OverviewSymbol[];

      const allSymbols = rawSymbols.filter((s) => !isExcluded(s.filePath));
      const symById = new Map(allSymbols.map((s) => [s.id, s]));

      const outEdges = new Map<number, number[]>();
      const inEdges = new Map<number, number[]>();
      for (const e of ctx.db
        .prepare(`SELECT from_symbol_id AS f, to_symbol_id AS t FROM edges WHERE kind = 'call'`)
        .all() as { f: number; t: number }[]) {
        if (!symById.has(e.f) || !symById.has(e.t)) continue;
        if (!outEdges.has(e.f)) outEdges.set(e.f, []);
        outEdges.get(e.f)!.push(e.t);
        if (!inEdges.has(e.t)) inEdges.set(e.t, []);
        inEdges.get(e.t)!.push(e.f);
      }

      // subsystems
      const byCommunity = new Map<number, OverviewSymbol[]>();
      for (const s of allSymbols) {
        if (s.community == null) continue;
        if (!byCommunity.has(s.community)) byCommunity.set(s.community, []);
        byCommunity.get(s.community)!.push(s);
      }
      const subsystems: Subsystem[] = [];
      for (const [cid, syms] of byCommunity) {
        if (syms.length < minCommunity) continue;
        syms.sort((a, b) => b.pr - a.pr);
        const dirCount = new Map<string, number>();
        for (const s of syms) {
          const d = dirname(s.filePath);
          dirCount.set(d, (dirCount.get(d) ?? 0) + 1);
        }
        const sortedDirs = [...dirCount].sort((a, b) => b[1] - a[1]);
        const dominantDir = sortedDirs[0]?.[0] ?? ".";
        const top = syms.slice(0, 5);
        const label = top
          .slice(0, 3)
          .map((s) => s.name)
          .join(" · ");
        const totalPr = syms.reduce((a, b) => a + b.pr, 0);
        subsystems.push({ id: cid, size: syms.length, totalPr, dominantDir, label, top });
      }
      subsystems.sort((a, b) => b.totalPr - a.totalPr);

      // API surface (Go: capital first letter, no in-package caller)
      const apiSurface: OverviewSymbol[] = [];
      for (const s of allSymbols) {
        if (!/^[A-Z]/.test(s.name)) continue;
        if (s.kind !== "function" && s.kind !== "method") continue;
        const callers = inEdges.get(s.id) ?? [];
        const inPkg = callers.some((cid) => {
          const c = symById.get(cid);
          return c && dirname(c.filePath) === dirname(s.filePath);
        });
        if (inPkg) continue;
        apiSurface.push(s);
      }
      apiSurface.sort((a, b) => b.pr - a.pr);

      // hot paths: greedy descent from API surface, dedupe by name across chain
      const seeds = [...apiSurface];
      const paths: HotPath[] = [];
      for (const seed of seeds.slice(0, 40)) {
        let cur = seed;
        const chain = [cur];
        const seenNames = new Set([cur.name]);
        for (let d = 0; d < maxDepth; d++) {
          const outs = (outEdges.get(cur.id) ?? [])
            .map((id) => symById.get(id))
            .filter((s): s is OverviewSymbol => !!s && !seenNames.has(s.name));
          if (outs.length === 0) break;
          const curDir = dirname(cur.filePath);
          outs.sort((a, b) => {
            const ax = dirname(a.filePath) !== curDir ? 1 : 0;
            const bx = dirname(b.filePath) !== curDir ? 1 : 0;
            if (ax !== bx) return bx - ax;
            return b.pr - a.pr;
          });
          const next = outs[0];
          if (!next) break;
          cur = next;
          seenNames.add(cur.name);
          chain.push(cur);
        }
        if (chain.length < 2) continue;
        paths.push({ chain, score: chain.reduce((a, b) => a + b.pr, 0) });
      }
      paths.sort((a, b) => b.score - a.score);
      const seenSig = new Set<string>();
      const uniqPaths: HotPath[] = [];
      for (const p of paths) {
        const sig = p.chain.map((s) => s.name).join("→");
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        uniqPaths.push(p);
        if (uniqPaths.length >= 15) break;
      }

      // tour: top API-surface symbol from each top subsystem
      const tour: OverviewSymbol[] = [];
      const tourCommunitiesSeen = new Set<number>();
      for (const s of apiSurface) {
        if (s.community == null || tourCommunitiesSeen.has(s.community)) continue;
        tourCommunitiesSeen.add(s.community);
        tour.push(s);
        if (tour.length >= 8) break;
      }

      const response: OverviewResponse = {
        generatedAt: Date.now(),
        filtered: { excluded: rawSymbols.length - allSymbols.length, kept: allSymbols.length },
        subsystems: subsystems.slice(0, 12),
        apiSurface: apiSurface.slice(0, 30),
        hotPaths: uniqPaths,
        tour,
      };
      return response;
    },
  );
}
