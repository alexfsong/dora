import { spawn, type ChildProcess } from "node:child_process";
import { pathToFileURL } from "node:url";
import {
  createMessageConnection,
  StreamMessageReader,
  StreamMessageWriter,
  DefinitionRequest,
  DidOpenTextDocumentNotification,
  ExitNotification,
  InitializedNotification,
  InitializeRequest,
  ReferencesRequest,
  ShutdownRequest,
  type MessageConnection,
  type Definition,
  type DefinitionLink,
  type InitializeParams,
  type Location,
  type LocationLink,
} from "vscode-languageserver-protocol/node.js";
import { LspError, type LspLanguage, type LspLocation } from "./types.js";
import { languageIdForFile, SERVERS } from "./registry.js";

export interface ClientOptions {
  readonly language: LspLanguage;
  readonly binaryPath: string;
  readonly rootPath: string;
  readonly initTimeoutMs?: number;
}

interface OpenDoc {
  readonly uri: string;
  readonly version: number;
}

export class LspClient {
  private readonly child: ChildProcess;
  private readonly conn: MessageConnection;
  private readonly opened = new Map<string, OpenDoc>();
  private disposed = false;
  private crashed: Error | null = null;

  constructor(
    readonly language: LspLanguage,
    child: ChildProcess,
    conn: MessageConnection,
    readonly rootPath: string
  ) {
    this.child = child;
    this.conn = conn;
    this.child.on("exit", (code, signal) => {
      if (!this.disposed) {
        this.crashed = new LspError(
          "SERVER_CRASHED",
          `LSP server for ${this.language} exited (code=${code}, signal=${signal})`
        );
      }
    });
    this.conn.onError(([err]) => {
      if (!this.disposed) this.crashed = err;
    });
  }

  static async start(opts: ClientOptions): Promise<LspClient> {
    const spec = SERVERS[opts.language];
    const child = spawn(opts.binaryPath, spec.args.slice(), {
      stdio: ["pipe", "pipe", "pipe"],
    });
    if (!child.stdin || !child.stdout) {
      throw new LspError("INIT_FAILED", `failed to attach stdio to ${opts.binaryPath}`);
    }
    child.stderr?.on("data", () => {});
    const conn = createMessageConnection(
      new StreamMessageReader(child.stdout),
      new StreamMessageWriter(child.stdin)
    );
    conn.listen();
    const client = new LspClient(opts.language, child, conn, opts.rootPath);
    await client.initialize(opts.initTimeoutMs ?? 30_000);
    return client;
  }

  private async initialize(timeoutMs: number): Promise<void> {
    const params: InitializeParams = {
      processId: process.pid,
      rootUri: pathToFileURL(this.rootPath).toString(),
      capabilities: {
        textDocument: {
          definition: { linkSupport: true },
          references: {},
          synchronization: { dynamicRegistration: false },
        },
        workspace: { workspaceFolders: true },
      },
      workspaceFolders: [{ uri: pathToFileURL(this.rootPath).toString(), name: "root" }],
    };
    try {
      await this.withTimeout(
        this.conn.sendRequest(InitializeRequest.type, params),
        timeoutMs,
        "initialize"
      );
      await this.conn.sendNotification(InitializedNotification.type, {});
    } catch (err) {
      await this.dispose();
      if (err instanceof LspError) throw err;
      throw new LspError("INIT_FAILED", `initialize failed: ${(err as Error).message}`, err);
    }
  }

  async ensureOpen(path: string, text: string): Promise<void> {
    this.assertAlive();
    const uri = pathToFileURL(path).toString();
    if (this.opened.has(uri)) return;
    const languageId = languageIdForFile(this.language, path);
    await this.conn.sendNotification(DidOpenTextDocumentNotification.type, {
      textDocument: { uri, languageId, version: 1, text },
    });
    this.opened.set(uri, { uri, version: 1 });
  }

  async references(path: string, line: number, col: number): Promise<LspLocation[]> {
    this.assertAlive();
    const uri = pathToFileURL(path).toString();
    try {
      const res = await this.conn.sendRequest(ReferencesRequest.type, {
        textDocument: { uri },
        position: { line: line - 1, character: col - 1 },
        context: { includeDeclaration: false },
      });
      return mapLocations(res ?? []);
    } catch (err) {
      throw new LspError("REQUEST_FAILED", `references failed: ${(err as Error).message}`, err);
    }
  }

  async definition(path: string, line: number, col: number): Promise<LspLocation[]> {
    this.assertAlive();
    const uri = pathToFileURL(path).toString();
    try {
      const res = await this.conn.sendRequest(DefinitionRequest.type, {
        textDocument: { uri },
        position: { line: line - 1, character: col - 1 },
      });
      return mapDefinition(res);
    } catch (err) {
      throw new LspError("REQUEST_FAILED", `definition failed: ${(err as Error).message}`, err);
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    try {
      await this.conn.sendRequest(ShutdownRequest.type).catch(() => {});
      await this.conn.sendNotification(ExitNotification.type).catch(() => {});
    } finally {
      this.conn.dispose();
      if (!this.child.killed) this.child.kill();
    }
  }

  isAlive(): boolean {
    return !this.disposed && this.crashed === null;
  }

  private assertAlive(): void {
    if (this.disposed) throw new LspError("DISPOSED", `LSP client for ${this.language} disposed`);
    if (this.crashed) throw this.crashed;
  }

  private withTimeout<T>(p: Thenable<T>, ms: number, label: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(
        () => reject(new LspError("TIMEOUT", `${label} timed out after ${ms}ms`)),
        ms
      );
      Promise.resolve(p).then(
        (v) => {
          clearTimeout(t);
          resolve(v);
        },
        (e) => {
          clearTimeout(t);
          reject(e);
        }
      );
    });
  }
}

function mapDefinition(res: Definition | DefinitionLink[] | null): LspLocation[] {
  if (!res) return [];
  if (Array.isArray(res)) {
    return res.map(mapLocOrLink);
  }
  return [mapLocOrLink(res)];
}

function mapLocations(res: Location[]): LspLocation[] {
  return res.map(mapLocOrLink);
}

function mapLocOrLink(loc: Location | LocationLink): LspLocation {
  if ("targetUri" in loc) {
    return {
      path: fileUriToPath(loc.targetUri),
      span: {
        startLine: loc.targetRange.start.line + 1,
        startCol: loc.targetRange.start.character + 1,
        endLine: loc.targetRange.end.line + 1,
        endCol: loc.targetRange.end.character + 1,
      },
    };
  }
  return {
    path: fileUriToPath(loc.uri),
    span: {
      startLine: loc.range.start.line + 1,
      startCol: loc.range.start.character + 1,
      endLine: loc.range.end.line + 1,
      endCol: loc.range.end.character + 1,
    },
  };
}

function fileUriToPath(uri: string): string {
  if (uri.startsWith("file://")) {
    return decodeURIComponent(new URL(uri).pathname);
  }
  return uri;
}
