import { describe, expect, test } from "vitest";
import { buildGraph } from "./types.js";
import { detectHeuristicEntryPoints, mergeEntryPoints } from "./entry-points.js";

describe("entry points", () => {
  test("heuristic: node with no incoming + has outgoing", () => {
    const nodes = [1, 2, 3];
    const edges = [
      { from: 1, to: 2, kind: "call" },
      { from: 2, to: 3, kind: "call" },
    ];
    const g = buildGraph(nodes, edges);
    const kinds = new Map([
      [1, "function"],
      [2, "function"],
      [3, "function"],
    ]);
    const eps = detectHeuristicEntryPoints(g, kinds);
    expect(eps.map((e) => e.symbolId)).toEqual([1]);
    expect(eps[0]!.source).toBe("heuristic");
  });

  test("heuristic excludes types/interfaces", () => {
    const nodes = [1, 2];
    const edges = [{ from: 1, to: 2, kind: "call" }];
    const g = buildGraph(nodes, edges);
    const kinds = new Map([
      [1, "interface"],
      [2, "function"],
    ]);
    const eps = detectHeuristicEntryPoints(g, kinds);
    expect(eps).toEqual([]);
  });

  test("merge prefers static when duplicate", () => {
    const merged = mergeEntryPoints(
      [{ symbolId: 1, kind: "python-main", source: "static" }],
      [{ symbolId: 1, kind: "graph-root", source: "heuristic" }]
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.kind).toBe("python-main");
    expect(merged[0]!.source).toBe("static");
  });
});
