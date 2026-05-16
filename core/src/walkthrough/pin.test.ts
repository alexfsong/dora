import { describe, it, expect } from "vitest";
import { buildGraph, type GraphEdge, type NodeId } from "../graph/types.js";
import { shortestCallPath, resolvePinPaths } from "./pin.js";
import { traverse } from "./traverse.js";
import type { SpanRef } from "./types.js";

function span(id: NodeId): SpanRef {
  return { filePath: `f${id}.ts`, startLine: id, startCol: 0, endLine: id + 1, endCol: 0 };
}
const c = (from: NodeId, to: NodeId): GraphEdge => ({ from, to, kind: "call" });

describe("shortestCallPath", () => {
  it("returns single-node path when from === to", () => {
    const g = buildGraph([1, 2], [c(1, 2)]);
    expect(shortestCallPath(g, 1, 1)).toEqual([1]);
  });

  it("finds direct edge path", () => {
    const g = buildGraph([1, 2], [c(1, 2)]);
    expect(shortestCallPath(g, 1, 2)).toEqual([1, 2]);
  });

  it("finds shortest among multiple paths", () => {
    // 1->2->3->4, 1->4
    const g = buildGraph([1, 2, 3, 4], [c(1, 2), c(2, 3), c(3, 4), c(1, 4)]);
    expect(shortestCallPath(g, 1, 4)).toEqual([1, 4]);
  });

  it("returns null when unreachable", () => {
    const g = buildGraph([1, 2, 3], [c(1, 2)]);
    expect(shortestCallPath(g, 1, 3)).toBeNull();
  });
});

describe("resolvePinPaths", () => {
  it("collects forced nodes from all pin paths", () => {
    const g = buildGraph([1, 2, 3, 4, 5], [c(1, 2), c(2, 3), c(1, 4), c(4, 5)]);
    const r = resolvePinPaths(g, 1, [3, 5]);
    expect(r.forcedNodes).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(r.unreachable).toEqual([]);
  });

  it("records unreachable pins", () => {
    const g = buildGraph([1, 2, 3], [c(1, 2)]);
    const r = resolvePinPaths(g, 1, [3]);
    expect(r.unreachable).toEqual([3]);
    expect(r.forcedNodes.has(3)).toBe(false);
  });
});

describe("pinned override drives BFS through low-importance nodes", () => {
  const knobs = { maxDepth: 8, minImportance: 0.5, pins: [] as NodeId[], level: "L4" as const };

  it("low-importance gateway included when pinned", () => {
    // 1 (1.0) -> 2 (0.05) -> 3 (0.9). Without pin, prune kills 2 and thus 3.
    const g = buildGraph([1, 2, 3], [c(1, 2), c(2, 3)]);
    const ranks = new Map<NodeId, number>([
      [1, 1],
      [2, 0.05],
      [3, 0.9],
    ]);
    const { forcedNodes } = resolvePinPaths(g, 1, [3]);
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: (id) => ranks.get(id) ?? 0,
      spanOf: span,
      knobs,
      forcedNodes,
    });
    expect(steps.map((s) => s.symbolId)).toEqual([1, 2, 3]);
    expect(steps[1]?.pinned).toBe(true);
    expect(steps[2]?.pinned).toBe(true);
  });
});
