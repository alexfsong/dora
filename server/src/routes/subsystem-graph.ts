import type { FastifyInstance } from "fastify";
import type { ServerContext } from "../types.js";
import { loadMacro } from "../lib/macro-lookup.js";

interface SubsystemNode {
  id: string;
  name: string;
  role: string;
  purpose: string;
  memberCount: number;
  topMemberId: number | null;
  topMemberName: string | null;
}

interface SubsystemEdge {
  from: string;
  to: string;
  weight: number;
}

export interface SubsystemGraphResponse {
  nodes: SubsystemNode[];
  edges: SubsystemEdge[];
  available: boolean;
}

interface MacroFull {
  subsystems: {
    name: string;
    role: string;
    purpose: string;
    members: { id: number; name: string; kind: string; filePath: string; pr?: number }[];
  }[];
  crossSub?: { topBridges?: { pair: string; edges: number }[] };
}

const BRIDGE_SEP_RE = /\s*[↔=]+>?\s*|\s*<->\s*/;

function splitPair(pair: string): [string, string] | null {
  const parts = pair
    .split(BRIDGE_SEP_RE)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length !== 2) return null;
  return [parts[0]!, parts[1]!];
}

interface MemberNode {
  symbolId: number;
  name: string;
  kind: string;
  filePath: string;
  pr: number;
}

interface MemberEdge {
  from: number;
  to: number;
  kind: string;
  count: number;
}

interface GhostNode {
  subsystem: string;
  role: string;
  edges: number;
  direction: "in" | "out";
}

export interface SubsystemDrillResponse {
  name: string;
  role: string;
  purpose: string;
  members: MemberNode[];
  intraEdges: MemberEdge[];
  ghosts: GhostNode[];
}

export function registerSubsystemGraphRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get("/graph/subsystems", async () => {
    const macro = loadMacro(ctx.repoPath) as MacroFull | null;
    if (!macro) {
      return { nodes: [], edges: [], available: false } satisfies SubsystemGraphResponse;
    }

    const nodes: SubsystemNode[] = macro.subsystems.map((sub) => {
      const sorted = [...sub.members].sort((a, b) => (b.pr ?? 0) - (a.pr ?? 0));
      const top = sorted[0] ?? null;
      return {
        id: sub.name,
        name: sub.name,
        role: sub.role,
        purpose: sub.purpose ?? "",
        memberCount: sub.members.length,
        topMemberId: top?.id ?? null,
        topMemberName: top?.name ?? null,
      };
    });

    const names = new Set(nodes.map((n) => n.id));
    const edges: SubsystemEdge[] = [];
    for (const b of macro.crossSub?.topBridges ?? []) {
      const pair = splitPair(b.pair);
      if (!pair) continue;
      const [a, c] = pair;
      if (!names.has(a) || !names.has(c)) continue;
      edges.push({ from: a, to: c, weight: b.edges });
    }

    return { nodes, edges, available: true } satisfies SubsystemGraphResponse;
  });

  app.get<{ Params: { name: string } }>("/graph/subsystem/:name", async (req, reply) => {
    const macro = loadMacro(ctx.repoPath) as MacroFull | null;
    if (!macro) {
      await reply.code(404).send({ error: "macro unavailable" });
      return;
    }
    const sub = macro.subsystems.find((s) => s.name === req.params.name);
    if (!sub) {
      await reply.code(404).send({ error: `subsystem not found: ${req.params.name}` });
      return;
    }

    const memberIds = new Set(sub.members.map((m) => m.id));
    const subOfSymbol = new Map<number, { name: string; role: string }>();
    for (const s of macro.subsystems) {
      for (const m of s.members) subOfSymbol.set(m.id, { name: s.name, role: s.role });
    }

    const memberList: MemberNode[] = sub.members.map((m) => ({
      symbolId: m.id,
      name: m.name,
      kind: m.kind,
      filePath: m.filePath,
      pr: m.pr ?? 0,
    }));

    if (memberIds.size === 0) {
      return {
        name: sub.name,
        role: sub.role,
        purpose: sub.purpose ?? "",
        members: memberList,
        intraEdges: [],
        ghosts: [],
      } satisfies SubsystemDrillResponse;
    }

    const placeholders = Array.from(memberIds)
      .map(() => "?")
      .join(",");
    const ids = Array.from(memberIds);
    const rows = ctx.db
      .prepare(
        `SELECT from_symbol_id AS f, to_symbol_id AS t, kind AS k, COUNT(*) AS c
           FROM edges
          WHERE kind IN ('call','reference')
            AND (from_symbol_id IN (${placeholders}) OR to_symbol_id IN (${placeholders}))
          GROUP BY from_symbol_id, to_symbol_id, kind`
      )
      .all(...ids, ...ids) as { f: number; t: number; k: string; c: number }[];

    const intraEdges: MemberEdge[] = [];
    const ghostMap = new Map<string, GhostNode>();
    for (const r of rows) {
      const fromIn = memberIds.has(r.f);
      const toIn = memberIds.has(r.t);
      if (fromIn && toIn) {
        intraEdges.push({ from: r.f, to: r.t, kind: r.k, count: r.c });
      } else if (fromIn && !toIn) {
        const other = subOfSymbol.get(r.t);
        if (!other || other.name === sub.name) continue;
        const key = `${other.name}|out`;
        const g = ghostMap.get(key) ?? {
          subsystem: other.name,
          role: other.role,
          edges: 0,
          direction: "out" as const,
        };
        g.edges += r.c;
        ghostMap.set(key, g);
      } else if (!fromIn && toIn) {
        const other = subOfSymbol.get(r.f);
        if (!other || other.name === sub.name) continue;
        const key = `${other.name}|in`;
        const g = ghostMap.get(key) ?? {
          subsystem: other.name,
          role: other.role,
          edges: 0,
          direction: "in" as const,
        };
        g.edges += r.c;
        ghostMap.set(key, g);
      }
    }

    return {
      name: sub.name,
      role: sub.role,
      purpose: sub.purpose ?? "",
      members: memberList,
      intraEdges,
      ghosts: Array.from(ghostMap.values()).sort((a, b) => b.edges - a.edges),
    } satisfies SubsystemDrillResponse;
  });

  app.get("/graph/directories", async () => {
    const files = ctx.db.prepare(`SELECT id, path, language FROM files`).all() as {
      id: number;
      path: string;
      language: string | null;
    }[];

    const topDirOf = (p: string): string => {
      const seg = p.split("/").filter(Boolean);
      return seg.length <= 1 ? "(root)" : seg[0]!;
    };

    const dirByFileId = new Map<number, string>();
    const dirCount = new Map<string, { files: number; langs: Set<string> }>();
    for (const f of files) {
      const d = topDirOf(f.path);
      dirByFileId.set(f.id, d);
      const e = dirCount.get(d) ?? { files: 0, langs: new Set<string>() };
      e.files += 1;
      if (f.language) e.langs.add(f.language);
      dirCount.set(d, e);
    }

    const edgeRows = ctx.db
      .prepare(
        `SELECT DISTINCT
            sf.id AS from_file,
            tf.id AS to_file
           FROM edges e
           JOIN symbols ss ON ss.id = e.from_symbol_id
           JOIN symbols ts ON ts.id = e.to_symbol_id
           JOIN files sf ON sf.id = ss.file_id
           JOIN files tf ON tf.id = ts.file_id
          WHERE sf.id != tf.id AND e.kind IN ('import','call')`
      )
      .all() as { from_file: number; to_file: number }[];

    const dirEdgeMap = new Map<string, { from: string; to: string; count: number }>();
    for (const r of edgeRows) {
      const a = dirByFileId.get(r.from_file);
      const b = dirByFileId.get(r.to_file);
      if (!a || !b || a === b) continue;
      const key = `${a}|${b}`;
      const e = dirEdgeMap.get(key) ?? { from: a, to: b, count: 0 };
      e.count += 1;
      dirEdgeMap.set(key, e);
    }

    const nodes = Array.from(dirCount.entries())
      .map(([dir, v]) => ({
        id: dir,
        name: dir,
        fileCount: v.files,
        languages: Array.from(v.langs),
      }))
      .sort((a, b) => b.fileCount - a.fileCount);

    return { nodes, edges: Array.from(dirEdgeMap.values()) };
  });
}
