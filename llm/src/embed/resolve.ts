import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { EMBED_MODELS, type EmbedModelId, type EmbedModelSpec } from "./registry.js";

export class EmbedConsentDeniedError extends Error {
  readonly code = "DORA_EMBED_CONSENT_DENIED";
  constructor(public readonly modelId: EmbedModelId) {
    super(`User declined to download embedding model "${modelId}"`);
  }
}

export class EmbedDownloadError extends Error {
  readonly code = "DORA_EMBED_DOWNLOAD_FAILED";
  constructor(message: string) {
    super(message);
  }
}

export interface ConsentRequest {
  readonly modelId: EmbedModelId;
  readonly approxBytes: number;
  readonly url: string;
  readonly destination: string;
}

export type ConsentCallback = (req: ConsentRequest) => Promise<boolean>;

export interface DownloadProgress {
  readonly receivedBytes: number;
  readonly totalBytes: number | null;
}

export type DownloadFn = (
  url: string,
  destination: string,
  onProgress?: (p: DownloadProgress) => void
) => Promise<void>;

export interface ResolveOptions {
  readonly modelId: EmbedModelId;
  readonly overridePath?: string | undefined;
  readonly homeDir?: string;
  readonly consent: ConsentCallback;
  readonly onProgress?: (p: DownloadProgress) => void;
  readonly download?: DownloadFn;
  readonly registry?: Partial<Record<EmbedModelId, EmbedModelSpec>>;
}

export interface ResolvedEmbedModel {
  readonly modelId: EmbedModelId;
  readonly path: string;
  readonly dim: number;
  readonly source: "override" | "cache" | "downloaded";
}

function modelDir(home: string, modelId: EmbedModelId): string {
  return join(home, ".dora", "models", modelId);
}

async function fileExists(p: string): Promise<boolean> {
  try {
    const s = await stat(p);
    return s.isFile() && s.size > 0;
  } catch {
    return false;
  }
}

export async function defaultHttpsDownload(
  url: string,
  destination: string,
  onProgress?: (p: DownloadProgress) => void
): Promise<void> {
  const tmp = `${destination}.partial`;
  await mkdir(dirname(destination), { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new EmbedDownloadError(`${url}: HTTP ${res.status}`);
  }
  const total = (() => {
    const h = res.headers.get("content-length");
    if (!h) return null;
    const n = Number.parseInt(h, 10);
    return Number.isFinite(n) ? n : null;
  })();
  let received = 0;
  const stream = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  stream.on("data", (chunk: Buffer) => {
    received += chunk.length;
    onProgress?.({ receivedBytes: received, totalBytes: total });
  });
  try {
    await pipeline(stream, createWriteStream(tmp));
    await rename(tmp, destination);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw new EmbedDownloadError((err as Error).message);
  }
}

async function verifySha(path: string, expected: string): Promise<void> {
  const { createReadStream } = await import("node:fs");
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  const got = hash.digest("hex");
  if (got !== expected) {
    await unlink(path).catch(() => undefined);
    throw new EmbedDownloadError(`sha256 mismatch: expected ${expected}, got ${got}`);
  }
}

export async function resolveEmbedModel(opts: ResolveOptions): Promise<ResolvedEmbedModel> {
  const registry = { ...EMBED_MODELS, ...(opts.registry ?? {}) };
  const spec = registry[opts.modelId];
  if (!spec) throw new Error(`unknown embed model "${opts.modelId}"`);

  if (opts.overridePath) {
    if (!(await fileExists(opts.overridePath))) {
      throw new EmbedDownloadError(`--embed-model-path not found: ${opts.overridePath}`);
    }
    return { modelId: spec.id, path: opts.overridePath, dim: spec.dim, source: "override" };
  }

  const home = opts.homeDir ?? homedir();
  const dir = modelDir(home, spec.id);
  const dest = join(dir, spec.fileName);

  if (await fileExists(dest)) {
    return { modelId: spec.id, path: dest, dim: spec.dim, source: "cache" };
  }

  const ok = await opts.consent({
    modelId: spec.id,
    approxBytes: spec.approxBytes,
    url: spec.url,
    destination: dest,
  });
  if (!ok) throw new EmbedConsentDeniedError(spec.id);

  await mkdir(dir, { recursive: true });
  const download = opts.download ?? defaultHttpsDownload;
  await download(spec.url, dest, opts.onProgress);
  if (spec.sha256) await verifySha(dest, spec.sha256);

  return { modelId: spec.id, path: dest, dim: spec.dim, source: "downloaded" };
}
