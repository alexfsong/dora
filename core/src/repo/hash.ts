import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export async function sha256OfFile(path: string): Promise<string> {
  const buf = await readFile(path);
  return createHash("sha256").update(buf).digest("hex");
}

export function sha256OfBuffer(buf: Uint8Array | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

export interface FileHashDiff {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  readonly removed: readonly string[];
  readonly unchanged: readonly string[];
}

export function diffHashes(
  current: ReadonlyMap<string, string>,
  previous: ReadonlyMap<string, string>
): FileHashDiff {
  const added: string[] = [];
  const changed: string[] = [];
  const unchanged: string[] = [];
  for (const [path, hash] of current) {
    const prev = previous.get(path);
    if (prev === undefined) added.push(path);
    else if (prev !== hash) changed.push(path);
    else unchanged.push(path);
  }
  const removed: string[] = [];
  for (const path of previous.keys()) {
    if (!current.has(path)) removed.push(path);
  }
  return { added, changed, removed, unchanged };
}
