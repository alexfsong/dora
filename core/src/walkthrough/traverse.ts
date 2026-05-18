import type { Graph, GraphEdge, NodeId } from "../graph/types.js";
import { stepId } from "./id.js";
import type {
  AbstractionLevel,
  ResolvedKnobs,
  SpanRef,
  StepEdgeMeta,
  WalkthroughStep,
} from "./types.js";

export interface TraversalInput {
  readonly callGraph: Graph;
  readonly entryPointSymbolId: NodeId;
  readonly importance: (id: NodeId) => number;
  readonly spanOf: (id: NodeId) => SpanRef | undefined;
  readonly edgeMeta?: (
    edge: GraphEdge
  ) => Omit<StepEdgeMeta, "fromSymbolId" | "toSymbolId" | "kind"> | undefined;
  readonly knobs: ResolvedKnobs;
  readonly forcedNodes?: ReadonlySet<NodeId>;
  readonly level?: AbstractionLevel;
}

function sortNeighbors(
  edges: ReadonlyArray<GraphEdge>,
  importance: (id: NodeId) => number
): GraphEdge[] {
  return [...edges].sort((a, b) => {
    const ia = importance(a.to);
    const ib = importance(b.to);
    if (ia !== ib) return ib - ia;
    return a.to - b.to;
  });
}

export function traverse(input: TraversalInput): WalkthroughStep[] {
  const { callGraph, entryPointSymbolId, importance, spanOf, edgeMeta, knobs } = input;
  const level: AbstractionLevel = input.level ?? knobs.level;
  const forced = input.forcedNodes ?? new Set<NodeId>();

  if (!callGraph.outEdges.has(entryPointSymbolId)) return [];

  const entrySpan = spanOf(entryPointSymbolId);
  if (entrySpan === undefined) return [];

  const visited = new Set<NodeId>([entryPointSymbolId]);
  const steps: WalkthroughStep[] = [];

  steps.push({
    id: stepId(entryPointSymbolId, [entryPointSymbolId]),
    entryPointSymbolId,
    symbolId: entryPointSymbolId,
    pathSymbolIds: [entryPointSymbolId],
    depth: 0,
    level,
    span: entrySpan,
    importance: importance(entryPointSymbolId),
    pinned: forced.has(entryPointSymbolId),
  });

  interface QueueItem {
    readonly node: NodeId;
    readonly path: ReadonlyArray<NodeId>;
    readonly depth: number;
    readonly edge: GraphEdge;
  }

  const queue: QueueItem[] = [];

  const seedEdges = sortNeighbors(callGraph.outEdges.get(entryPointSymbolId) ?? [], importance);
  for (const e of seedEdges) {
    if (visited.has(e.to)) continue;
    queue.push({ node: e.to, path: [entryPointSymbolId, e.to], depth: 1, edge: e });
  }

  while (queue.length > 0) {
    const item = queue.shift()!;
    if (visited.has(item.node)) continue;
    visited.add(item.node);

    if (item.depth > knobs.maxDepth) continue;

    const imp = importance(item.node);
    const pinned = forced.has(item.node);
    if (!pinned && imp < knobs.minImportance) continue;

    const span = spanOf(item.node);
    if (span === undefined) continue;

    const meta = edgeMeta?.(item.edge);
    const edge: StepEdgeMeta = {
      fromSymbolId: item.edge.from,
      toSymbolId: item.edge.to,
      kind: item.edge.kind,
      resolution: meta?.resolution ?? "static",
      ...(meta?.candidateTargets ? { candidateTargets: meta.candidateTargets } : {}),
      ...(meta?.site ? { site: meta.site } : {}),
    };

    steps.push({
      id: stepId(entryPointSymbolId, item.path),
      entryPointSymbolId,
      symbolId: item.node,
      pathSymbolIds: item.path,
      depth: item.depth,
      level,
      span,
      edge,
      importance: imp,
      pinned,
    });

    if (item.depth >= knobs.maxDepth) continue;
    const outs = sortNeighbors(callGraph.outEdges.get(item.node) ?? [], importance);
    for (const e of outs) {
      if (visited.has(e.to)) continue;
      queue.push({ node: e.to, path: [...item.path, e.to], depth: item.depth + 1, edge: e });
    }
  }

  return steps;
}
