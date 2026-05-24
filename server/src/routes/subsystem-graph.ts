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
  const parts = pair.split(BRIDGE_SEP_RE).map((s) => s.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  return [parts[0]!, parts[1]!];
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
}
