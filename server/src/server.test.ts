import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { openCodeIndex } from "@dora/core";
import type { LLMProvider } from "@dora/llm";
import { createServer } from "./server.js";
import { createOutboundCounter } from "./counter.js";
import { generateCsrfToken } from "./security.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function fakeProvider(text = "ok"): LLMProvider {
  return {
    id: "fake",
    defaultModelId: "fake-model",
    async complete() {
      return { text, modelId: "fake-model" };
    },
  };
}

function buildContext() {
  const dir = mkdtempSync(join(tmpdir(), "dora-srv-"));
  tmpDirs.push(dir);
  const idx = openCodeIndex({ path: join(dir, ".dora", "index.db") });
  const counter = createOutboundCounter();
  const ctx = {
    db: idx.db,
    repoPath: dir,
    llm: fakeProvider(),
    counter,
    version: "0.0.0-test",
    csrfToken: generateCsrfToken(),
  };
  return { ctx, dir, close: () => idx.close(), db: idx.db };
}

function seedGraph(db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO files (id, path, content_hash, language, byte_size, last_indexed_at) VALUES
       (1, 'src/a.ts', 'h', 'ts', 100, 111),
       (2, 'src/b.ts', 'h', 'ts', 100, 222)`
  ).run();
  for (const [id, fileId, name, line] of [
    [1, 1, "entry", 10],
    [2, 1, "helper", 30],
    [3, 2, "deep", 5],
  ] as const) {
    db.prepare(
      `INSERT INTO symbols (id, file_id, kind, name, fq_name, start_line, start_col, end_line, end_col, byte_start, byte_end)
       VALUES (?, ?, 'function', ?, ?, ?, 0, ?, 10, 0, 100)`
    ).run(id, fileId, name, name, line, line + 5);
  }
  db.prepare(
    `INSERT INTO edges (id, from_symbol_id, to_symbol_id, kind, resolution,
        site_file_id, site_start_line, site_start_col, site_end_line, site_end_col)
     VALUES (1, 1, 2, 'call', 'static', 1, 1, 0, 1, 10),
            (2, 2, 3, 'call', 'static', 1, 1, 0, 1, 10)`
  ).run();
  for (const [id, score] of [
    [1, 1.0],
    [2, 0.6],
    [3, 0.4],
  ] as const) {
    db.prepare(`INSERT INTO pagerank_scores (symbol_id, score, run_id) VALUES (?, ?, 'r1')`).run(
      id,
      score
    );
  }
}

describe("server endpoints", () => {
  it("GET /status returns provider + counters + index state", async () => {
    const { ctx, close } = buildContext();
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/status" });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        provider: { id: string; modelId: string };
        outboundCalls: { session: number; lifetime: number };
        version: string;
      };
      expect(body.provider.id).toBe("fake");
      expect(body.provider.modelId).toBe("fake-model");
      expect(body.outboundCalls.session).toBe(0);
      expect(body.version).toBe("0.0.0-test");
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /csrf returns the token", async () => {
    const { ctx, close } = buildContext();
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/csrf" });
      expect(res.statusCode).toBe(200);
      expect((res.json() as { token: string }).token).toBe(ctx.csrfToken);
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /index/summary aggregates counts", async () => {
    const { ctx, db, close } = buildContext();
    try {
      seedGraph(db);
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/index/summary" });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        fileCount: number;
        symbolCount: number;
        edgeCount: number;
        langs: { language: string; files: number }[];
      };
      expect(body.fileCount).toBe(2);
      expect(body.symbolCount).toBe(3);
      expect(body.edgeCount).toBe(2);
      expect(body.langs).toEqual([{ language: "ts", files: 2 }]);
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /graph/level/3 returns top nodes by pagerank", async () => {
    const { ctx, db, close } = buildContext();
    try {
      seedGraph(db);
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({
        method: "GET",
        url: "/graph/level/3",
        headers: { origin: "http://localhost:0" },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { nodes: { symbolId: number; score: number }[] };
      expect(body.nodes[0]?.symbolId).toBe(1);
      expect(body.nodes[0]?.score).toBe(1);
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /walkthrough/1 returns BFS steps", async () => {
    const { ctx, db, close } = buildContext();
    try {
      seedGraph(db);
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/walkthrough/1" });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        walkthrough: { steps: { symbolId: number }[] };
      };
      expect(body.walkthrough.steps.map((s) => s.symbolId)).toEqual([1, 2, 3]);
      await srv.close();
    } finally {
      close();
    }
  });

  it("POST /walkthrough/zoom requires a step body", async () => {
    const { ctx, close } = buildContext();
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({
        method: "POST",
        url: "/walkthrough/zoom",
        headers: { origin: "http://localhost:0", "x-dora-csrf": ctx.csrfToken },
        payload: {},
      });
      expect(res.statusCode).toBe(400);
      await srv.close();
    } finally {
      close();
    }
  });

  it("POST /walkthrough/zoom returns 409 when already-deepest", async () => {
    const { ctx, db, close } = buildContext();
    try {
      seedGraph(db);
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({
        method: "POST",
        url: "/walkthrough/zoom",
        headers: { origin: "http://localhost:0", "x-dora-csrf": ctx.csrfToken },
        payload: {
          step: {
            id: "step-x",
            entryPointSymbolId: 1,
            symbolId: 1,
            pathSymbolIds: [1],
            depth: 0,
            level: "L4",
            span: { filePath: "src/a.ts", startLine: 10, startCol: 0, endLine: 15, endCol: 10 },
            importance: 1,
            pinned: false,
          },
        },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: "zoom-unavailable", reason: "already-deepest" });
      await srv.close();
    } finally {
      close();
    }
  });

  it("serves index.html from uiDir at /", async () => {
    const { ctx, close } = buildContext();
    const uiDir = mkdtempSync(join(tmpdir(), "dora-ui-"));
    tmpDirs.push(uiDir);
    writeFileSync(join(uiDir, "index.html"), "<html>dora-ui</html>");
    try {
      const srv = await createServer({ context: ctx, uiDir });
      const res = await srv.app.inject({ method: "GET", url: "/" });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("dora-ui");
      await srv.close();
    } finally {
      close();
    }
  });

  it("falls back to index.html for SPA routes", async () => {
    const { ctx, close } = buildContext();
    const uiDir = mkdtempSync(join(tmpdir(), "dora-ui-"));
    tmpDirs.push(uiDir);
    writeFileSync(join(uiDir, "index.html"), "<html>spa-root</html>");
    try {
      const srv = await createServer({ context: ctx, uiDir });
      const res = await srv.app.inject({ method: "GET", url: "/anything/nested" });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain("spa-root");
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /entry-points joins symbol metadata", async () => {
    const { ctx, db, close } = buildContext();
    try {
      seedGraph(db);
      db.prepare(
        `INSERT INTO entry_points (symbol_id, kind, source, framework, run_id) VALUES (1, 'main', 'heuristic', NULL, 'r1')`
      ).run();
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/entry-points" });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        entries: { symbolId: number; name: string; entryKind: string }[];
      };
      expect(body.entries).toHaveLength(1);
      expect(body.entries[0]).toMatchObject({ symbolId: 1, name: "entry", entryKind: "main" });
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /graph/modules returns inter-file edges", async () => {
    const { ctx, db, close } = buildContext();
    try {
      seedGraph(db);
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/graph/modules" });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        nodes: unknown[];
        edges: { from_file: number; to_file: number }[];
      };
      expect(body.nodes).toHaveLength(2);
      expect(body.edges).toEqual([{ from_file: 1, to_file: 2 }]);
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /narration/status reports cached + stale", async () => {
    const { ctx, db, close } = buildContext();
    try {
      db.prepare(
        `INSERT INTO narration_cache (step_or_symbol_id, content_hash, model_id, prompt_version, narration, status, created_at)
         VALUES ('step-1', 'OLD_HASH', 'm', 'v1', 'narr', 'verified', 1)`
      ).run();
      const srv = await createServer({ context: ctx });

      const fresh = await srv.app.inject({
        method: "GET",
        url: "/narration/status?stepOrSymbolId=step-1&currentHash=OLD_HASH",
      });
      expect(fresh.json()).toMatchObject({ cached: true, stale: false });

      const stale = await srv.app.inject({
        method: "GET",
        url: "/narration/status?stepOrSymbolId=step-1&currentHash=NEW_HASH",
      });
      expect(stale.json()).toMatchObject({ cached: true, stale: true });

      const missing = await srv.app.inject({
        method: "GET",
        url: "/narration/status?stepOrSymbolId=missing",
      });
      expect(missing.json()).toEqual({ cached: false, stale: false });
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /source returns sliced file content with highlight range", async () => {
    const { ctx, dir, close } = buildContext();
    writeFileSync(join(dir, "hello.txt"), "a\nb\nc\nd\ne\nf\n");
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({
        method: "GET",
        url: "/source?path=hello.txt&start=2&end=4&contextLines=1",
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as {
        startLine: number;
        endLine: number;
        text: string;
        highlight: { startLine: number; endLine: number };
      };
      expect(body.startLine).toBe(1);
      expect(body.endLine).toBe(5);
      expect(body.text).toBe("a\nb\nc\nd\ne");
      expect(body.highlight).toEqual({ startLine: 2, endLine: 4 });
      await srv.close();
    } finally {
      close();
    }
  });

  it("GET /source rejects path traversal", async () => {
    const { ctx, close } = buildContext();
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({ method: "GET", url: "/source?path=../etc/passwd" });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: "path-outside-repo" });
      await srv.close();
    } finally {
      close();
    }
  });

  it("rejects unsafe POST without CSRF token", async () => {
    const { ctx, close } = buildContext();
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({
        method: "POST",
        url: "/narration",
        headers: { origin: "http://localhost:0" },
        payload: {
          span: { filePath: "a", startLine: 1, endLine: 1, text: "x" },
          stepOrSymbolId: "s",
        },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "bad-csrf" });
      await srv.close();
    } finally {
      close();
    }
  });

  it("rejects POST with bad origin", async () => {
    const { ctx, close } = buildContext();
    try {
      const srv = await createServer({ context: ctx });
      const res = await srv.app.inject({
        method: "POST",
        url: "/narration",
        headers: { origin: "http://evil.example.com", "x-dora-csrf": ctx.csrfToken },
        payload: {
          span: { filePath: "a", startLine: 1, endLine: 1, text: "x" },
          stepOrSymbolId: "s",
        },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: "bad-origin" });
      await srv.close();
    } finally {
      close();
    }
  });
});
