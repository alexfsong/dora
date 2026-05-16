import { spawn as nodeSpawn } from "node:child_process";
import type { CompletionRequest, CompletionResponse, LLMProvider } from "../provider.js";

export interface SpawnResult {
  readonly stdout: AsyncIterable<string> | Promise<string>;
  readonly stderr: Promise<string>;
  readonly exitCode: Promise<number>;
  writeStdin(text: string): Promise<void>;
  closeStdin(): void;
}

export type SpawnFn = (cmd: string, args: ReadonlyArray<string>) => SpawnResult;

const DEFAULT_BIN = "claude";
const DEFAULT_MODEL = "claude-opus-4-7";

export interface ClaudeCliOptions {
  readonly bin?: string;
  readonly modelId?: string;
  readonly extraArgs?: ReadonlyArray<string>;
  readonly spawnFn?: SpawnFn;
  readonly timeoutMs?: number;
}

export class ClaudeCliError extends Error {
  readonly code = "DORA_LLM_CLAUDE_CLI";
  constructor(
    message: string,
    public readonly exitCode: number,
    public readonly stderr: string
  ) {
    super(message);
  }
}

function defaultSpawn(cmd: string, args: ReadonlyArray<string>): SpawnResult {
  const child = nodeSpawn(cmd, [...args], { stdio: ["pipe", "pipe", "pipe"] });
  const stderrBuf: string[] = [];
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => stderrBuf.push(chunk));

  const stdoutPromise = new Promise<string>((resolve, reject) => {
    const chunks: string[] = [];
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => chunks.push(chunk));
    child.stdout.on("end", () => resolve(chunks.join("")));
    child.stdout.on("error", reject);
  });

  const exitPromise = new Promise<number>((resolve, reject) => {
    child.on("exit", (code) => resolve(code ?? 0));
    child.on("error", reject);
  });

  const stderrPromise = exitPromise.then(() => stderrBuf.join(""));

  return {
    stdout: stdoutPromise,
    stderr: stderrPromise,
    exitCode: exitPromise,
    async writeStdin(text: string): Promise<void> {
      await new Promise<void>((resolve, reject) => {
        child.stdin.write(text, "utf8", (err) => (err ? reject(err) : resolve()));
      });
    },
    closeStdin(): void {
      child.stdin.end();
    },
  };
}

async function readAll(stream: SpawnResult["stdout"]): Promise<string> {
  if (stream instanceof Promise) return stream;
  const parts: string[] = [];
  for await (const chunk of stream) parts.push(chunk);
  return parts.join("");
}

export function createClaudeCliProvider(options: ClaudeCliOptions = {}): LLMProvider {
  const bin = options.bin ?? DEFAULT_BIN;
  const modelId = options.modelId ?? DEFAULT_MODEL;
  const spawnFn = options.spawnFn ?? defaultSpawn;

  return {
    id: "claude-cli",
    defaultModelId: modelId,
    async complete(req: CompletionRequest): Promise<CompletionResponse> {
      // NOTE: do NOT pass --bare. The Claude Code CLI's --bare mode requires
      // ANTHROPIC_API_KEY (or apiKeyHelper) and explicitly refuses OAuth/keychain,
      // which means it cannot use the user's Pro/Max subscription. Without --bare
      // we still pass --system-prompt to fully replace the default agent prompt,
      // and --no-session-persistence so Dora's calls don't pollute Claude Code
      // session history.
      const args = [
        "--print",
        "--no-session-persistence",
        "--output-format",
        "text",
        "--system-prompt",
        req.system,
        "--model",
        req.modelId,
        ...(options.extraArgs ?? []),
      ];
      const handle = spawnFn(bin, args);
      await handle.writeStdin(req.user);
      handle.closeStdin();

      const [text, exit, stderr] = await Promise.all([
        readAll(handle.stdout),
        handle.exitCode,
        handle.stderr,
      ]);

      if (exit !== 0) {
        throw new ClaudeCliError(
          `claude CLI exited with code ${exit}: ${stderr.slice(0, 500)}`,
          exit,
          stderr
        );
      }
      return { text: text.trimEnd(), modelId: req.modelId };
    },
  };
}
