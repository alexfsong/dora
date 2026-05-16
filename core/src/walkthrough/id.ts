import { blake3 } from "@noble/hashes/blake3.js";
import type { NodeId } from "../graph/types.js";

const UNIT_SEPARATOR = "";

function toBytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function toHex(bytes: Uint8Array, byteLen: number): string {
  let out = "";
  for (let i = 0; i < byteLen; i++) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

export function stepId(entryPointSymbolId: NodeId, pathSymbolIds: ReadonlyArray<NodeId>): string {
  const parts = [String(entryPointSymbolId), ...pathSymbolIds.map(String)];
  const joined = parts.join(UNIT_SEPARATOR);
  const digest = blake3(toBytes(joined));
  return toHex(digest, 16);
}

export function walkthroughId(entryPointSymbolId: NodeId): string {
  const digest = blake3(toBytes(`walkthrough${UNIT_SEPARATOR}${entryPointSymbolId}`));
  return toHex(digest, 16);
}

export function adapterRootId(framework: string, adapterSymbolId: NodeId): string {
  return `adapter:${framework}:${adapterSymbolId}`;
}
