import { describe, expect, test } from "vitest";
import { DEFAULT_STOPWORDS, stopwordRestartWeights } from "./stopwords.js";
import { buildGraph } from "./types.js";
import { pageRank } from "./pagerank.js";

describe("stopwords", () => {
  test("downweights matched names", () => {
    const names = new Map([
      [1, "main"],
      [2, "createUser"],
      [3, "utils"],
    ]);
    const w = stopwordRestartWeights(names);
    expect(w.get(1)).toBeLessThan(w.get(2)!);
    expect(w.get(3)).toBeLessThan(w.get(2)!);
  });

  test("custom stopword set overrides default", () => {
    const names = new Map([
      [1, "main"],
      [2, "alpha"],
    ]);
    const w = stopwordRestartWeights(names, { stopwords: new Set(["alpha"]) });
    expect(w.get(2)).toBeLessThan(w.get(1)!);
  });

  test("case-insensitive match", () => {
    const names = new Map([
      [1, "MAIN"],
      [2, "createUser"],
    ]);
    const w = stopwordRestartWeights(names);
    expect(w.get(1)).toBeLessThan(w.get(2)!);
  });

  test("pagerank with stopword restart penalizes stopword nodes", () => {
    const nodes = [1, 2, 3];
    const edges = [
      { from: 2, to: 1, kind: "call" },
      { from: 3, to: 1, kind: "call" },
    ];
    const g = buildGraph(nodes, edges);
    const names = new Map([
      [1, "main"],
      [2, "alpha"],
      [3, "beta"],
    ]);
    const restart = stopwordRestartWeights(names);
    const rPlain = pageRank(g);
    const rPenalized = pageRank(g, { restartWeights: restart });
    expect(rPenalized.scores.get(1)!).toBeLessThan(rPlain.scores.get(1)!);
    expect(DEFAULT_STOPWORDS.has("main")).toBe(true);
  });
});
