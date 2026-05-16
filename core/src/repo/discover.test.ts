import { describe, expect, test, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverRepo } from "./discover.js";

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function tmpRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "dora-discover-"));
  tmpDirs.push(dir);
  return dir;
}

describe("discoverRepo", () => {
  test("walks a directory and respects .gitignore + .doraignore", async () => {
    const root = tmpRepo();
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, "src", "a.ts"), "export {};");
    writeFileSync(join(root, "src", "b.py"), "x = 1");
    writeFileSync(join(root, "node_modules", "junk.js"), "// ignored by defaults");
    writeFileSync(join(root, "skip.log"), "noise");
    writeFileSync(join(root, "secret.ts"), "// per-repo ignored");
    writeFileSync(join(root, ".gitignore"), "*.log\n");
    writeFileSync(join(root, ".doraignore"), "secret.ts\n");

    const result = await discoverRepo({ root });
    expect(result.files).toEqual([".doraignore", ".gitignore", "src/a.ts", "src/b.py"]);
    expect(result.hasGit).toBe(false);
  });

  test("walks a known fixture", async () => {
    const result = await discoverRepo({ root: "test-fixtures/py" });
    expect([...result.files].sort()).toEqual(["README.md", "app.py", "formatter.py", "greeter.py"]);
  });
});
