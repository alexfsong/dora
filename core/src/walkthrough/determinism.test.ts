import { describe, it, expect } from "vitest";
import { buildGraph, type GraphEdge, type NodeId } from "../graph/types.js";
import { traverse } from "./traverse.js";
import { resolvePinPaths } from "./pin.js";
import type { SpanRef } from "./types.js";

function span(id: NodeId): SpanRef {
  return { filePath: `f${id}.ts`, startLine: id, startCol: 0, endLine: id + 1, endCol: 0 };
}
const c = (from: NodeId, to: NodeId): GraphEdge => ({ from, to, kind: "call" });

function buildFixture() {
  const nodes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const edges = [
    c(1, 2),
    c(1, 3),
    c(1, 4),
    c(2, 5),
    c(2, 6),
    c(3, 6),
    c(3, 7),
    c(4, 7),
    c(4, 8),
    c(5, 9),
    c(6, 9),
    c(7, 10),
    c(8, 10),
    c(9, 1),
    c(10, 2),
  ];
  return buildGraph(nodes, edges);
}

const ranks = new Map<NodeId, number>([
  [1, 1.0],
  [2, 0.8],
  [3, 0.7],
  [4, 0.6],
  [5, 0.5],
  [6, 0.5],
  [7, 0.4],
  [8, 0.3],
  [9, 0.2],
  [10, 0.1],
]);

function run(): unknown {
  const g = buildFixture();
  const { forcedNodes } = resolvePinPaths(g, 1, [10]);
  const steps = traverse({
    callGraph: g,
    entryPointSymbolId: 1,
    importance: (id) => ranks.get(id) ?? 0,
    spanOf: span,
    edgeMeta: (e) => ({ resolution: e.to % 2 === 0 ? "static" : "inferred" }),
    knobs: { maxDepth: 5, minImportance: 0.25, pins: [10], level: "L4" },
    forcedNodes,
  });
  return JSON.parse(JSON.stringify(steps));
}

describe("walkthrough determinism", () => {
  it("produces byte-identical output across 100 runs", () => {
    const baseline = JSON.stringify(run());
    for (let i = 0; i < 100; i++) {
      const actual = JSON.stringify(run());
      expect(actual).toBe(baseline);
    }
  });

  it("identical step IDs across runs", () => {
    const a = run() as Array<{ id: string }>;
    const b = run() as Array<{ id: string }>;
    expect(a.map((s) => s.id)).toEqual(b.map((s) => s.id));
  });
});
