import { describe, expect, it } from "vitest";
import { ClaudeCliError, createClaudeCliProvider, type SpawnFn } from "./claude-cli.js";

function fakeSpawn(stdout: string, exitCode = 0, stderr = ""): SpawnFn {
  return (_cmd, _args) => ({
    stdout: Promise.resolve(stdout),
    stderr: Promise.resolve(stderr),
    exitCode: Promise.resolve(exitCode),
    writeStdin: async () => undefined,
    closeStdin: () => undefined,
  });
}

describe("ClaudeCliProvider", () => {
  it("invokes claude with --bare/--print + correct flags and returns stdout", async () => {
    const captured: { cmd?: string; args?: ReadonlyArray<string>; stdin?: string } = {};
    const spawnFn: SpawnFn = (cmd, args) => {
      captured.cmd = cmd;
      captured.args = args;
      return {
        stdout: Promise.resolve("response text\n"),
        stderr: Promise.resolve(""),
        exitCode: Promise.resolve(0),
        async writeStdin(text: string) {
          captured.stdin = (captured.stdin ?? "") + text;
        },
        closeStdin: () => undefined,
      };
    };
    const provider = createClaudeCliProvider({ spawnFn, modelId: "claude-opus-4-7" });
    const out = await provider.complete({
      system: "be terse",
      user: "hello",
      modelId: "claude-opus-4-7",
    });
    expect(out.text).toBe("response text");
    expect(out.modelId).toBe("claude-opus-4-7");
    expect(captured.cmd).toBe("claude");
    expect(captured.args).not.toContain("--bare");
    expect(captured.args).toContain("--print");
    expect(captured.args).toContain("--no-session-persistence");
    expect(captured.args).toContain("text");
    expect(captured.args).toContain("--system-prompt");
    expect(captured.args).toContain("be terse");
    expect(captured.args).toContain("--model");
    expect(captured.args).toContain("claude-opus-4-7");
    expect(captured.stdin).toBe("hello");
  });

  it("throws ClaudeCliError on non-zero exit with stderr", async () => {
    const provider = createClaudeCliProvider({
      spawnFn: fakeSpawn("", 1, "boom: not authenticated"),
    });
    await expect(
      provider.complete({ system: "", user: "x", modelId: "claude-opus-4-7" })
    ).rejects.toBeInstanceOf(ClaudeCliError);
  });

  it("respects custom bin and extraArgs", async () => {
    const captured: { cmd?: string; args?: ReadonlyArray<string> } = {};
    const spawnFn: SpawnFn = (cmd, args) => {
      captured.cmd = cmd;
      captured.args = args;
      return {
        stdout: Promise.resolve("ok"),
        stderr: Promise.resolve(""),
        exitCode: Promise.resolve(0),
        writeStdin: async () => undefined,
        closeStdin: () => undefined,
      };
    };
    const provider = createClaudeCliProvider({
      bin: "/usr/local/bin/claude",
      spawnFn,
      extraArgs: ["--effort", "high"],
    });
    await provider.complete({ system: "", user: "x", modelId: "claude-opus-4-7" });
    expect(captured.cmd).toBe("/usr/local/bin/claude");
    expect(captured.args).toContain("--effort");
    expect(captured.args).toContain("high");
  });
});
