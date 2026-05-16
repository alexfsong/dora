import type { Graph, NodeId } from "../graph/types.js";

export function shortestCallPath(
  callGraph: Graph,
  from: NodeId,
  to: NodeId
): NodeId[] | null {
  if (from === to) return [from];
  if (!callGraph.outEdges.has(from)) return null;
  if (!callGraph.outEdges.has(to)) return null;

  const parent = new Map<NodeId, NodeId>();
  const visited = new Set<NodeId>([from]);
  const queue: NodeId[] = [from];

  while (queue.length > 0) {
    const node = queue.shift()!;
    const outs = callGraph.outEdges.get(node) ?? [];
    const sorted = [...outs].sort((a, b) => a.to - b.to);
    for (const e of sorted) {
      if (visited.has(e.to)) continue;
      visited.add(e.to);
      parent.set(e.to, node);
      if (e.to === to) {
        const path: NodeId[] = [to];
        let cur: NodeId | undefined = parent.get(to);
        while (cur !== undefined) {
          path.push(cur);
          cur = parent.get(cur);
        }
        return path.reverse();
      }
      queue.push(e.to);
    }
  }
  return null;
}

export interface PinResolution {
  readonly forcedNodes: ReadonlySet<NodeId>;
  readonly pinPaths: ReadonlyMap<NodeId, ReadonlyArray<NodeId>>;
  readonly unreachable: ReadonlyArray<NodeId>;
}

export function resolvePinPaths(
  callGraph: Graph,
  entryPointSymbolId: NodeId,
  pins: ReadonlyArray<NodeId>
): PinResolution {
  const forced = new Set<NodeId>();
  const pinPaths = new Map<NodeId, ReadonlyArray<NodeId>>();
  const unreachable: NodeId[] = [];
  for (const pin of pins) {
    const path = shortestCallPath(callGraph, entryPointSymbolId, pin);
    if (path === null) {
      unreachable.push(pin);
      continue;
    }
    pinPaths.set(pin, path);
    for (const n of path) forced.add(n);
  }
  return { forcedNodes: forced, pinPaths, unreachable };
}
