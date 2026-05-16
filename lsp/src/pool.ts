import { LspClient } from "./client.js";
import { resolveBinary, type InstallOptions } from "./install.js";
import type { LspLanguage } from "./types.js";

export interface PoolOptions {
  readonly rootPath: string;
  readonly install?: InstallOptions;
  readonly initTimeoutMs?: number;
}

interface Entry {
  readonly client: Promise<LspClient>;
}

export class LspPool {
  private readonly entries = new Map<LspLanguage, Entry>();
  private disposed = false;

  constructor(private readonly opts: PoolOptions) {}

  async get(language: LspLanguage): Promise<LspClient> {
    if (this.disposed) throw new Error("LspPool disposed");
    const existing = this.entries.get(language);
    if (existing) return existing.client;
    const started = this.start(language);
    this.entries.set(language, { client: started });
    try {
      return await started;
    } catch (err) {
      this.entries.delete(language);
      throw err;
    }
  }

  async restart(language: LspLanguage): Promise<LspClient> {
    const existing = this.entries.get(language);
    if (existing) {
      this.entries.delete(language);
      try {
        const client = await existing.client;
        await client.dispose();
      } catch {
        // ignore: client failed to start; nothing to dispose
      }
    }
    return this.get(language);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    const all = Array.from(this.entries.values());
    this.entries.clear();
    await Promise.all(
      all.map(async (e) => {
        try {
          const c = await e.client;
          await c.dispose();
        } catch {
          // ignore: best-effort dispose
        }
      })
    );
  }

  private async start(language: LspLanguage): Promise<LspClient> {
    const bin = await resolveBinary(language, this.opts.install ?? {});
    return LspClient.start({
      language,
      binaryPath: bin.path,
      rootPath: this.opts.rootPath,
      ...(this.opts.initTimeoutMs !== undefined ? { initTimeoutMs: this.opts.initTimeoutMs } : {}),
    });
  }
}
