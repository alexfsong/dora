import type { Graph, GraphEdge, NodeId } from "./types.js";

export interface LouvainOptions {
  readonly resolution?: number;
  readonly maxPasses?: number;
  readonly initialAssignment?: ReadonlyMap<NodeId, number>;
  readonly edgeWeight?: (edge: GraphEdge) => number;
}

export function louvain(graph: Graph, opts: LouvainOptions = {}): Map<NodeId, number> {
  const resolution = opts.resolution ?? 1.0;
  const maxPasses = opts.maxPasses ?? 20;
  const weight = opts.edgeWeight ?? ((e: GraphEdge) => e.weight ?? 1);

  const adj = symmetricAdjacency(graph, weight);
  const community = new Map<NodeId, number>();
  const nodes = [...graph.nodes].sort((a, b) => Number(a) - Number(b));
  if (opts.initialAssignment) {
    let next = 0;
    const seen = new Map<number, number>();
    for (const n of nodes) {
      const k = opts.initialAssignment.get(n);
      if (k !== undefined) {
        if (!seen.has(k)) seen.set(k, next++);
        community.set(n, seen.get(k)!);
      } else {
        community.set(n, next++);
      }
    }
  } else {
    nodes.forEach((n, i) => community.set(n, i));
  }

  const nodeWeight = new Map<NodeId, number>();
  let m2 = 0;
  for (const n of nodes) {
    let w = 0;
    for (const [, ew] of adj.get(n) ?? []) w += ew;
    nodeWeight.set(n, w);
    m2 += w;
  }
  if (m2 === 0) return community;

  const commWeight = new Map<number, number>();
  for (const n of nodes) {
    const c = community.get(n)!;
    commWeight.set(c, (commWeight.get(c) ?? 0) + (nodeWeight.get(n) ?? 0));
  }

  for (let pass = 0; pass < maxPasses; pass++) {
    let moved = false;
    for (const n of nodes) {
      const nW = nodeWeight.get(n) ?? 0;
      const neighbors = adj.get(n) ?? new Map<NodeId, number>();
      const cnow = community.get(n)!;
      const linksToComm = new Map<number, number>();
      let selfLoop = 0;
      for (const [nb, w] of neighbors) {
        if (nb === n) {
          selfLoop += w;
          continue;
        }
        const cb = community.get(nb)!;
        linksToComm.set(cb, (linksToComm.get(cb) ?? 0) + w);
      }
      commWeight.set(cnow, (commWeight.get(cnow) ?? 0) - nW);
      const knowCnow = linksToComm.get(cnow) ?? 0;
      let bestGain = 0;
      let bestComm = cnow;
      for (const [c, kic] of linksToComm) {
        const sigmaTot = commWeight.get(c) ?? 0;
        const gain = kic - (resolution * sigmaTot * nW) / m2;
        if (gain > bestGain || (gain === bestGain && c < bestComm)) {
          bestGain = gain;
          bestComm = c;
        }
      }
      const gainStay = knowCnow - (resolution * (commWeight.get(cnow) ?? 0) * nW) / m2 + selfLoop;
      if (gainStay > bestGain || (gainStay === bestGain && cnow < bestComm)) {
        bestComm = cnow;
      }
      commWeight.set(bestComm, (commWeight.get(bestComm) ?? 0) + nW);
      if (bestComm !== cnow) {
        community.set(n, bestComm);
        moved = true;
      }
    }
    if (!moved) break;
  }

  return renumberCommunities(community, nodes);
}

function symmetricAdjacency(
  graph: Graph,
  weight: (e: GraphEdge) => number
): Map<NodeId, Map<NodeId, number>> {
  const adj = new Map<NodeId, Map<NodeId, number>>();
  for (const n of graph.nodes) adj.set(n, new Map());
  for (const n of graph.nodes) {
    const outs = graph.outEdges.get(n) ?? [];
    for (const e of outs) {
      const w = weight(e);
      adj.get(e.from)!.set(e.to, (adj.get(e.from)!.get(e.to) ?? 0) + w);
      adj.get(e.to)!.set(e.from, (adj.get(e.to)!.get(e.from) ?? 0) + w);
    }
  }
  return adj;
}

function renumberCommunities(
  community: ReadonlyMap<NodeId, number>,
  nodes: ReadonlyArray<NodeId>
): Map<NodeId, number> {
  const renumber = new Map<number, number>();
  const out = new Map<NodeId, number>();
  let next = 0;
  for (const n of nodes) {
    const c = community.get(n)!;
    if (!renumber.has(c)) renumber.set(c, next++);
    out.set(n, renumber.get(c)!);
  }
  return out;
}

export function folderHierarchyPrior(
  paths: ReadonlyMap<NodeId, string>,
  depth = 2
): Map<NodeId, number> {
  const buckets = new Map<string, number>();
  const out = new Map<NodeId, number>();
  let next = 0;
  for (const [id, path] of paths) {
    const parts = path.split("/").filter((p) => p.length > 0);
    const key = parts.slice(0, depth).join("/");
    let bucket = buckets.get(key);
    if (bucket === undefined) {
      bucket = next++;
      buckets.set(key, bucket);
    }
    out.set(id, bucket);
  }
  return out;
}
