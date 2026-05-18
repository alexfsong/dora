import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, DEFAULT_CONFIG } from "./config.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function mkTemp(prefix = "dora-cli-cfg-"): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(d);
  return d;
}

describe("loadConfig", () => {
  it("returns defaults when no config files exist", () => {
    const cwd = mkTemp();
    const home = mkTemp("dora-home-");
    const { config, sources } = loadConfig({ cwd, homeOverride: home });
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(sources.every((s) => !s.exists)).toBe(true);
  });

  it("merges repo config over user config", () => {
    const cwd = mkTemp();
    const home = mkTemp("dora-home-");
    mkdirSync(join(home, ".config", "dora"), { recursive: true });
    writeFileSync(
      join(home, ".config", "dora", "config.yaml"),
      "provider: ollama\nmodelId: llama3.2\nserver:\n  port: 9000\n"
    );
    mkdirSync(join(cwd, ".dora"));
    writeFileSync(
      join(cwd, ".dora", "config.yaml"),
      "server:\n  port: 8080\nwalkthrough:\n  maxDepth: 4\n"
    );

    const { config, sources } = loadConfig({ cwd, homeOverride: home });
    expect(config.provider).toBe("ollama");
    expect(config.modelId).toBe("llama3.2");
    expect(config.server.port).toBe(8080);
    expect(config.server.host).toBe("127.0.0.1");
    expect(config.walkthrough.maxDepth).toBe(4);
    expect(sources.every((s) => s.exists)).toBe(true);
  });

  it("rejects yaml whose root is an array", () => {
    const cwd = mkTemp();
    const home = mkTemp("dora-home-");
    mkdirSync(join(cwd, ".dora"));
    writeFileSync(join(cwd, ".dora", "config.yaml"), "- 1\n- 2\n");
    expect(() => loadConfig({ cwd, homeOverride: home })).toThrow(/expected object/);
  });
});
