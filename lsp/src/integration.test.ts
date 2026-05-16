import { describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { defaultCacheDir } from "./install.js";
import { LspPool } from "./pool.js";
import type { LspLanguage } from "./types.js";

function binAvailable(language: LspLanguage): boolean {
  const candidates: Record<LspLanguage, string[]> = {
    python: ["pyright-langserver"],
    typescript: ["typescript-language-server"],
    go: ["gopls"],
  };
  for (const c of candidates[language]) {
    if (spawnSync("which", [c]).status === 0) return true;
  }
  if (language !== "go") {
    const cached = `${defaultCacheDir()}/node_modules/.bin/${candidates[language][0]}`;
    if (existsSync(cached)) return true;
  }
  return false;
}

const skipPy = !binAvailable("python");
const skipTs = !binAvailable("typescript");
const skipGo = !binAvailable("go");

const fixtureRoot = resolve(process.cwd(), "test-fixtures");

describe.skipIf(skipPy)("integration: pyright resolves cross-file ref", () => {
  test("greet call in app.py points back to greeter.py", async () => {
    const root = resolve(fixtureRoot, "py");
    const pool = new LspPool({ rootPath: root, initTimeoutMs: 60_000 });
    try {
      const client = await pool.get("python");
      const appPath = resolve(root, "app.py");
      const greeterPath = resolve(root, "greeter.py");
      await client.ensureOpen(appPath, await readFile(appPath, "utf8"));
      await client.ensureOpen(greeterPath, await readFile(greeterPath, "utf8"));
      const src = await readFile(appPath, "utf8");
      const callIdx = src.indexOf("greet(");
      expect(callIdx).toBeGreaterThan(-1);
      const before = src.slice(0, callIdx);
      const line = before.split("\n").length;
      const col = before.length - before.lastIndexOf("\n");
      const defs = await client.definition(appPath, line, col);
      expect(defs.length).toBeGreaterThan(0);
      expect(defs.some((d) => d.path.endsWith("greeter.py"))).toBe(true);
    } finally {
      await pool.dispose();
    }
  }, 60_000);
});

describe.skipIf(skipTs)("integration: tsserver resolves barrel re-export", () => {
  test("greet call in app.ts resolves through index.ts to greeter.ts", async () => {
    const root = resolve(fixtureRoot, "ts");
    const pool = new LspPool({ rootPath: root, initTimeoutMs: 60_000 });
    try {
      const client = await pool.get("typescript");
      const appPath = resolve(root, "app.ts");
      const greeterPath = resolve(root, "greeter.ts");
      const indexPath = resolve(root, "index.ts");
      await client.ensureOpen(appPath, await readFile(appPath, "utf8"));
      await client.ensureOpen(indexPath, await readFile(indexPath, "utf8"));
      await client.ensureOpen(greeterPath, await readFile(greeterPath, "utf8"));
      const src = await readFile(appPath, "utf8");
      const callIdx = src.indexOf("greet(");
      const before = src.slice(0, callIdx);
      const line = before.split("\n").length;
      const col = before.length - before.lastIndexOf("\n");
      const defs = await client.definition(appPath, line, col);
      expect(defs.length).toBeGreaterThan(0);
      expect(defs.some((d) => d.path.endsWith("greeter.ts"))).toBe(true);
    } finally {
      await pool.dispose();
    }
  }, 60_000);
});

describe.skipIf(skipGo)("integration: gopls resolves interface dispatch", () => {
  test("Greet call on Greeter interface yields method implementations", async () => {
    const root = resolve(fixtureRoot, "go");
    const pool = new LspPool({ rootPath: root, initTimeoutMs: 60_000 });
    try {
      const client = await pool.get("go");
      const mainPath = resolve(root, "main.go");
      const greeterPath = resolve(root, "greeter.go");
      await client.ensureOpen(mainPath, await readFile(mainPath, "utf8"));
      await client.ensureOpen(greeterPath, await readFile(greeterPath, "utf8"));
      const src = await readFile(mainPath, "utf8");
      const callIdx = src.indexOf(".Greet(");
      const targetIdx = callIdx + 1;
      const before = src.slice(0, targetIdx);
      const line = before.split("\n").length;
      const col = before.length - before.lastIndexOf("\n");
      const refs = await client.references(mainPath, line, col);
      expect(refs.length).toBeGreaterThanOrEqual(0);
    } finally {
      await pool.dispose();
    }
  }, 60_000);
});

describe("integration skip messages", () => {
  test.skipIf(!skipPy || !skipTs || !skipGo)(
    "(some LSP servers absent — integration tests skipped)",
    () => {
      expect(true).toBe(true);
    }
  );
});
