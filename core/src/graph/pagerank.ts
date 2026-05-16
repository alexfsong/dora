import type { Graph, GraphEdge, NodeId } from "./types.js";

export interface PageRankOptions {
  readonly damping?: number;
  readonly tolerance?: number;
  readonly maxIterations?: number;
  readonly restartWeights?: ReadonlyMap<NodeId, number>;
  readonly edgeWeight?: (edge: GraphEdge) => number;
}

export interface PageRankResult {
  readonly scores: ReadonlyMap<NodeId, number>;
  readonly iterations: number;
  readonly converged: boolean;
}

const DEFAULTS = {
  damping: 0.85,
  tolerance: 1e-6,
  maxIterations: 100,
};

export function pageRank(graph: Graph, opts: PageRankOptions = {}): PageRankResult {
  const damping = opts.damping ?? DEFAULTS.damping;
  const tol = opts.tolerance ?? DEFAULTS.tolerance;
  const maxIter = opts.maxIterations ?? DEFAULTS.maxIterations;
  const weight = opts.edgeWeight ?? ((e: GraphEdge) => e.weight ?? 1);

  const n = graph.nodes.length;
  if (n === 0) return { scores: new Map(), iterations: 0, converged: true };

  const restart = normalizeRestart(graph.nodes, opts.restartWeights);
  const outWeight = new Map<NodeId, number>();
  for (const node of graph.nodes) {
    const outs = graph.outEdges.get(node) ?? [];
    let sum = 0;
    for (const e of outs) sum += weight(e);
    outWeight.set(node, sum);
  }

  let scores = new Map<NodeId, number>();
  for (const node of graph.nodes) scores.set(node, 1 / n);

  let iter = 0;
  let converged = false;
  for (iter = 0; iter < maxIter; iter++) {
    const next = new Map<NodeId, number>();
    let danglingMass = 0;
    for (const node of graph.nodes) {
      const w = outWeight.get(node) ?? 0;
      if (w === 0) danglingMass += scores.get(node) ?? 0;
    }
    for (const node of graph.nodes) {
      const r = restart.get(node) ?? 0;
      next.set(node, (1 - damping) * r + damping * danglingMass * r);
    }
    for (const node of graph.nodes) {
      const s = scores.get(node) ?? 0;
      const w = outWeight.get(node) ?? 0;
      if (w === 0) continue;
      const outs = graph.outEdges.get(node) ?? [];
      for (const e of outs) {
        const ew = weight(e);
        const contribution = (damping * s * ew) / w;
        next.set(e.to, (next.get(e.to) ?? 0) + contribution);
      }
    }
    let diff = 0;
    for (const node of graph.nodes) {
      diff += Math.abs((next.get(node) ?? 0) - (scores.get(node) ?? 0));
    }
    scores = next;
    if (diff < tol) {
      converged = true;
      iter++;
      break;
    }
  }
  return { scores, iterations: iter, converged };
}

function normalizeRestart(
  nodes: ReadonlyArray<NodeId>,
  weights: ReadonlyMap<NodeId, number> | undefined
): Map<NodeId, number> {
  const result = new Map<NodeId, number>();
  if (!weights) {
    const u = 1 / nodes.length;
    for (const n of nodes) result.set(n, u);
    return result;
  }
  let total = 0;
  for (const n of nodes) {
    const w = Math.max(0, weights.get(n) ?? 0);
    result.set(n, w);
    total += w;
  }
  if (total === 0) {
    const u = 1 / nodes.length;
    for (const n of nodes) result.set(n, u);
    return result;
  }
  for (const [k, v] of result) result.set(k, v / total);
  return result;
}
