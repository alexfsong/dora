import type { Graph, NodeId } from "./types.js";

export type EntryPointSource = "static" | "heuristic";

export interface EntryPointRecord {
  readonly symbolId: NodeId;
  readonly kind: string;
  readonly source: EntryPointSource;
  readonly framework?: string;
}

export interface HeuristicOptions {
  readonly minOutDegree?: number;
  readonly excludeKinds?: ReadonlySet<string>;
}

export function detectHeuristicEntryPoints(
  graph: Graph,
  symbolKinds: ReadonlyMap<NodeId, string>,
  opts: HeuristicOptions = {}
): EntryPointRecord[] {
  const minOut = opts.minOutDegree ?? 1;
  const excludeKinds = opts.excludeKinds ?? new Set(["type", "interface", "method"]);
  const out: EntryPointRecord[] = [];
  for (const node of graph.nodes) {
    const inc = graph.inEdges.get(node) ?? [];
    const outs = graph.outEdges.get(node) ?? [];
    if (inc.length > 0) continue;
    if (outs.length < minOut) continue;
    const kind = symbolKinds.get(node) ?? "";
    if (excludeKinds.has(kind)) continue;
    out.push({ symbolId: node, kind: "graph-root", source: "heuristic" });
  }
  return out;
}

export function mergeEntryPoints(
  staticEPs: ReadonlyArray<EntryPointRecord>,
  heuristicEPs: ReadonlyArray<EntryPointRecord>
): EntryPointRecord[] {
  const seen = new Set<NodeId>();
  const out: EntryPointRecord[] = [];
  for (const ep of staticEPs) {
    if (seen.has(ep.symbolId)) continue;
    seen.add(ep.symbolId);
    out.push(ep);
  }
  for (const ep of heuristicEPs) {
    if (seen.has(ep.symbolId)) continue;
    seen.add(ep.symbolId);
    out.push(ep);
  }
  return out;
}
