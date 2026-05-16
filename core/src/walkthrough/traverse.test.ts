import { describe, it, expect } from "vitest";
import { buildGraph, type GraphEdge, type NodeId } from "../graph/types.js";
import { traverse } from "./traverse.js";
import type { SpanRef } from "./types.js";

function span(id: NodeId): SpanRef {
  return { filePath: `f${id}.ts`, startLine: id, startCol: 0, endLine: id + 1, endCol: 0 };
}

function callEdge(from: NodeId, to: NodeId): GraphEdge {
  return { from, to, kind: "call" };
}

const knobs = {
  maxDepth: 8,
  minImportance: 0,
  pins: [] as NodeId[],
  level: "L4" as const,
};

describe("traverse", () => {
  it("returns empty when entry has no outgoing edges and no span", () => {
    const g = buildGraph([1], []);
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: () => 1,
      spanOf: () => undefined,
      knobs,
    });
    expect(steps).toEqual([]);
  });

  it("includes entry as first step", () => {
    const g = buildGraph([1], []);
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: () => 1,
      spanOf: span,
      knobs,
    });
    expect(steps).toHaveLength(1);
    expect(steps[0]?.depth).toBe(0);
    expect(steps[0]?.symbolId).toBe(1);
    expect(steps[0]?.pathSymbolIds).toEqual([1]);
  });

  it("BFS expands in PageRank-desc order, tiebreak by id asc", () => {
    // 1 -> 2 (rank 0.1), 1 -> 3 (rank 0.5), 1 -> 4 (rank 0.5)
    const g = buildGraph([1, 2, 3, 4], [callEdge(1, 2), callEdge(1, 3), callEdge(1, 4)]);
    const ranks = new Map([
      [1, 1],
      [2, 0.1],
      [3, 0.5],
      [4, 0.5],
    ]);
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: (id) => ranks.get(id) ?? 0,
      spanOf: span,
      knobs,
    });
    expect(steps.map((s) => s.symbolId)).toEqual([1, 3, 4, 2]);
  });

  it("honors maxDepth", () => {
    // 1 -> 2 -> 3 -> 4
    const g = buildGraph(
      [1, 2, 3, 4],
      [callEdge(1, 2), callEdge(2, 3), callEdge(3, 4)]
    );
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: () => 1,
      spanOf: span,
      knobs: { ...knobs, maxDepth: 2 },
    });
    expect(steps.map((s) => s.symbolId)).toEqual([1, 2, 3]);
    expect(steps.every((s) => s.depth <= 2)).toBe(true);
  });

  it("prunes by minImportance unless forced", () => {
    // 1 -> 2 (low) -> 3 (high)
    const g = buildGraph([1, 2, 3], [callEdge(1, 2), callEdge(2, 3)]);
    const ranks = new Map([
      [1, 1],
      [2, 0.05],
      [3, 0.9],
    ]);
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: (id) => ranks.get(id) ?? 0,
      spanOf: span,
      knobs: { ...knobs, minImportance: 0.1 },
    });
    expect(steps.map((s) => s.symbolId)).toEqual([1]);

    // Force node 2 onto the path → BFS can reach 3
    const stepsForced = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: (id) => ranks.get(id) ?? 0,
      spanOf: span,
      knobs: { ...knobs, minImportance: 0.1 },
      forcedNodes: new Set([2]),
    });
    expect(stepsForced.map((s) => s.symbolId)).toEqual([1, 2, 3]);
    expect(stepsForced[1]?.pinned).toBe(true);
  });

  it("handles cycles via visited set", () => {
    const g = buildGraph(
      [1, 2, 3],
      [callEdge(1, 2), callEdge(2, 3), callEdge(3, 1), callEdge(3, 2)]
    );
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: () => 1,
      spanOf: span,
      knobs,
    });
    const ids = steps.map((s) => s.symbolId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([1, 2, 3]);
  });

  it("propagates edge resolution + candidates from edgeMeta", () => {
    const g = buildGraph([1, 2], [callEdge(1, 2)]);
    const steps = traverse({
      callGraph: g,
      entryPointSymbolId: 1,
      importance: () => 1,
      spanOf: span,
      edgeMeta: () => ({ resolution: "inferred", candidateTargets: [2, 9] }),
      knobs,
    });
    expect(steps[1]?.edge?.resolution).toBe("inferred");
    expect(steps[1]?.edge?.candidateTargets).toEqual([2, 9]);
  });
});
