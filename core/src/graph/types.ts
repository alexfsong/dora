export type NodeId = number;

export type EdgeKind = "call" | "import" | "reference" | "contains";

export interface GraphEdge {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly kind: EdgeKind | string;
  readonly weight?: number;
}

export interface Graph {
  readonly nodes: ReadonlyArray<NodeId>;
  readonly outEdges: ReadonlyMap<NodeId, ReadonlyArray<GraphEdge>>;
  readonly inEdges: ReadonlyMap<NodeId, ReadonlyArray<GraphEdge>>;
}

export function buildGraph(nodes: Iterable<NodeId>, edges: Iterable<GraphEdge>): Graph {
  const nodeSet = new Set<NodeId>(nodes);
  const out = new Map<NodeId, GraphEdge[]>();
  const inc = new Map<NodeId, GraphEdge[]>();
  for (const n of nodeSet) {
    out.set(n, []);
    inc.set(n, []);
  }
  for (const e of edges) {
    if (!nodeSet.has(e.from) || !nodeSet.has(e.to)) continue;
    out.get(e.from)!.push(e);
    inc.get(e.to)!.push(e);
  }
  return { nodes: Array.from(nodeSet), outEdges: out, inEdges: inc };
}
