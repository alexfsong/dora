import { describe, expect, test } from "vitest";
import type { LspClient } from "./client.js";
import {
  resolveDefinitionAsEdges,
  resolveReferencesAsEdges,
  type SymbolLocator,
} from "./resolve.js";
import { LspError, type LspLocation } from "./types.js";

function fakeClient(opts: {
  refs?: LspLocation[];
  defs?: LspLocation[];
  throws?: Error;
}): LspClient {
  const ensureOpen = async (): Promise<void> => {};
  const references = async (): Promise<LspLocation[]> => {
    if (opts.throws) throw opts.throws;
    return opts.refs ?? [];
  };
  const definition = async (): Promise<LspLocation[]> => {
    if (opts.throws) throw opts.throws;
    return opts.defs ?? [];
  };
  return { ensureOpen, references, definition } as unknown as LspClient;
}

const noLocator: SymbolLocator = {
  findEnclosingSymbol: () => null,
};

const mapLocator: (m: Record<string, string>) => SymbolLocator = (m) => ({
  findEnclosingSymbol: (path, line, col) => {
    const key = `${path}:${line}:${col}`;
    const id = m[key];
    return id
      ? { id, path, span: { startLine: line, startCol: col, endLine: line, endCol: col } }
      : null;
  },
});

describe("resolve", () => {
  test("references → static edges via locator", async () => {
    const loc: LspLocation = {
      path: "/x/greeter.py",
      span: { startLine: 5, startCol: 1, endLine: 5, endCol: 10 },
    };
    const client = fakeClient({ refs: [loc] });
    const res = await resolveReferencesAsEdges({
      client,
      locator: mapLocator({ "/x/greeter.py:5:1": "sym-greet" }),
      path: "/x/app.py",
      source: "...",
      line: 3,
      col: 5,
    });
    expect(res.degraded).toBe(false);
    expect(res.edges).toHaveLength(1);
    expect(res.edges[0]!.toSymbolId).toBe("sym-greet");
    expect(res.edges[0]!.resolution).toBe("static");
  });

  test("locator misses → no edge produced", async () => {
    const loc: LspLocation = {
      path: "/x/y.py",
      span: { startLine: 1, startCol: 1, endLine: 1, endCol: 1 },
    };
    const client = fakeClient({ refs: [loc] });
    const res = await resolveReferencesAsEdges({
      client,
      locator: noLocator,
      path: "/x/a.py",
      source: "",
      line: 1,
      col: 1,
    });
    expect(res.degraded).toBe(false);
    expect(res.edges).toEqual([]);
  });

  test("LSP throws → degraded with warning", async () => {
    const client = fakeClient({
      throws: new LspError("REQUEST_FAILED", "boom"),
    });
    const res = await resolveDefinitionAsEdges({
      client,
      locator: noLocator,
      path: "/x/a.py",
      source: "",
      line: 1,
      col: 1,
    });
    expect(res.degraded).toBe(true);
    expect(res.warning).toContain("REQUEST_FAILED");
    expect(res.edges).toEqual([]);
  });

  test("plain Error also degrades cleanly", async () => {
    const client = fakeClient({ throws: new Error("kaboom") });
    const res = await resolveReferencesAsEdges({
      client,
      locator: noLocator,
      path: "/x/a.py",
      source: "",
      line: 1,
      col: 1,
    });
    expect(res.degraded).toBe(true);
    expect(res.warning).toContain("kaboom");
  });
});
