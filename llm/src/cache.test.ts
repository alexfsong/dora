import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCodeIndex } from "@dora/core";
import type { DatabaseSync } from "node:sqlite";
import {
  clearNarrationCache,
  getNarration,
  hashContent,
  isRetiredStepId,
  putNarration,
  retireStepId,
} from "./cache.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function fresh(): { db: DatabaseSync; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "dora-cache-"));
  tmpDirs.push(dir);
  const idx = openCodeIndex({ path: join(dir, ".dora", "index.db") });
  return { db: idx.db, close: () => idx.close() };
}

const key = {
  stepOrSymbolId: "step-a",
  contentHash: hashContent("hello"),
  modelId: "fake-model",
  promptVersion: "node-narration@1",
};

describe("narration cache", () => {
  it("get returns null on miss", () => {
    const { db, close } = fresh();
    try {
      expect(getNarration(db, key)).toBeNull();
    } finally {
      close();
    }
  });

  it("put then get returns the row", () => {
    const { db, close } = fresh();
    try {
      putNarration(db, key, "narration text", "verified", 1234);
      const row = getNarration(db, key);
      expect(row?.narration).toBe("narration text");
      expect(row?.status).toBe("verified");
      expect(row?.createdAt).toBe(1234);
    } finally {
      close();
    }
  });

  it("put twice on same key replaces the row (upsert)", () => {
    const { db, close } = fresh();
    try {
      putNarration(db, key, "v1", "verified", 100);
      putNarration(db, key, "v2", "degraded", 200);
      const row = getNarration(db, key);
      expect(row?.narration).toBe("v2");
      expect(row?.status).toBe("degraded");
    } finally {
      close();
    }
  });

  it("different model id is a different cache slot", () => {
    const { db, close } = fresh();
    try {
      putNarration(db, key, "claude text", "verified", 100);
      const ollamaKey = { ...key, modelId: "ollama" };
      expect(getNarration(db, ollamaKey)).toBeNull();
    } finally {
      close();
    }
  });

  it("different content hash invalidates", () => {
    const { db, close } = fresh();
    try {
      putNarration(db, key, "v1", "verified", 100);
      const edited = { ...key, contentHash: hashContent("edited") };
      expect(getNarration(db, edited)).toBeNull();
    } finally {
      close();
    }
  });

  it("clear removes by id", () => {
    const { db, close } = fresh();
    try {
      putNarration(db, key, "x", "verified", 100);
      expect(clearNarrationCache(db, "step-a")).toBe(1);
      expect(getNarration(db, key)).toBeNull();
    } finally {
      close();
    }
  });

  it("retired step ids are tracked idempotently", () => {
    const { db, close } = fresh();
    try {
      expect(isRetiredStepId(db, "old")).toBe(false);
      retireStepId(db, "old", "path-changed");
      retireStepId(db, "old", "path-changed"); // idempotent
      expect(isRetiredStepId(db, "old")).toBe(true);
    } finally {
      close();
    }
  });
});
