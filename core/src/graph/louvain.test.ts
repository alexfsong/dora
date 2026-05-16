import { describe, expect, test } from "vitest";
import { buildGraph } from "./types.js";
import { folderHierarchyPrior, louvain } from "./louvain.js";

describe("louvain", () => {
  test("two cliques bridged by a single edge → two communities", () => {
    const nodes = [1, 2, 3, 4, 5, 6];
    const edges = [
      { from: 1, to: 2, kind: "call" },
      { from: 2, to: 3, kind: "call" },
      { from: 3, to: 1, kind: "call" },
      { from: 4, to: 5, kind: "call" },
      { from: 5, to: 6, kind: "call" },
      { from: 6, to: 4, kind: "call" },
      { from: 3, to: 4, kind: "call" },
    ];
    const g = buildGraph(nodes, edges);
    const c = louvain(g);
    expect(c.get(1)).toBe(c.get(2));
    expect(c.get(2)).toBe(c.get(3));
    expect(c.get(4)).toBe(c.get(5));
    expect(c.get(5)).toBe(c.get(6));
    expect(c.get(1)).not.toBe(c.get(4));
  });

  test("empty / edgeless graph → singletons-by-initial-assignment", () => {
    const g = buildGraph([1, 2, 3], []);
    const c = louvain(g);
    expect(c.size).toBe(3);
  });

  test("initial assignment respected when no edges", () => {
    const g = buildGraph([1, 2, 3], []);
    const init = new Map([
      [1, 100],
      [2, 100],
      [3, 200],
    ]);
    const c = louvain(g, { initialAssignment: init });
    expect(c.get(1)).toBe(c.get(2));
    expect(c.get(1)).not.toBe(c.get(3));
  });

  test("renumbering is dense starting at 0", () => {
    const nodes = [1, 2];
    const edges = [{ from: 1, to: 2, kind: "call" }];
    const g = buildGraph(nodes, edges);
    const c = louvain(g);
    const values = [...c.values()].sort();
    expect(values[0]).toBe(0);
  });
});

describe("folderHierarchyPrior", () => {
  test("same prefix → same bucket", () => {
    const paths = new Map([
      [1, "src/auth/login.ts"],
      [2, "src/auth/signup.ts"],
      [3, "src/billing/charge.ts"],
    ]);
    const prior = folderHierarchyPrior(paths, 2);
    expect(prior.get(1)).toBe(prior.get(2));
    expect(prior.get(1)).not.toBe(prior.get(3));
  });
});
