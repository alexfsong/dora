import { describe, expect, test } from "vitest";
import { buildGraph } from "./types.js";
import { pageRank } from "./pagerank.js";

describe("pageRank", () => {
  test("empty graph yields empty scores", () => {
    const g = buildGraph([], []);
    const r = pageRank(g);
    expect(r.scores.size).toBe(0);
    expect(r.converged).toBe(true);
  });

  test("symmetric triangle: equal scores", () => {
    const nodes = [1, 2, 3];
    const edges = [
      { from: 1, to: 2, kind: "call" },
      { from: 2, to: 3, kind: "call" },
      { from: 3, to: 1, kind: "call" },
    ];
    const g = buildGraph(nodes, edges);
    const r = pageRank(g);
    expect(r.converged).toBe(true);
    const s1 = r.scores.get(1)!;
    const s2 = r.scores.get(2)!;
    const s3 = r.scores.get(3)!;
    expect(s1).toBeCloseTo(s2, 4);
    expect(s2).toBeCloseTo(s3, 4);
  });

  test("hub gets higher score than spokes", () => {
    const nodes = [1, 2, 3, 4];
    const edges = [
      { from: 2, to: 1, kind: "call" },
      { from: 3, to: 1, kind: "call" },
      { from: 4, to: 1, kind: "call" },
    ];
    const g = buildGraph(nodes, edges);
    const r = pageRank(g);
    const hub = r.scores.get(1)!;
    for (const n of [2, 3, 4]) {
      expect(hub).toBeGreaterThan(r.scores.get(n)!);
    }
    let total = 0;
    for (const v of r.scores.values()) total += v;
    expect(total).toBeCloseTo(1, 3);
  });

  test("personalized restart concentrates mass on seed", () => {
    const nodes = [1, 2, 3];
    const edges = [
      { from: 1, to: 2, kind: "call" },
      { from: 2, to: 3, kind: "call" },
      { from: 3, to: 1, kind: "call" },
    ];
    const g = buildGraph(nodes, edges);
    const restart = new Map([
      [1, 1],
      [2, 0],
      [3, 0],
    ]);
    const r = pageRank(g, { restartWeights: restart });
    expect(r.scores.get(1)!).toBeGreaterThan(r.scores.get(2)!);
    expect(r.scores.get(1)!).toBeGreaterThan(r.scores.get(3)!);
  });

  test("dangling node mass redistributed", () => {
    const g = buildGraph([1, 2], [{ from: 1, to: 2, kind: "call" }]);
    const r = pageRank(g);
    let total = 0;
    for (const v of r.scores.values()) total += v;
    expect(total).toBeCloseTo(1, 3);
  });
});
