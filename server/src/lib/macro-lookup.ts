import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface MacroMember {
  id: number;
  filePath: string;
  name: string;
  kind: string;
}
export interface MacroSub {
  name: string;
  role: string;
  purpose: string;
  topicProfile?: string[];
  members: MacroMember[];
}
export interface MacroCache {
  subsystems: MacroSub[];
}
export interface IdentityCache {
  name: string;
  description: string | null;
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

export function loadMacro(repoPath: string): MacroCache | null {
  return readJson<MacroCache>(resolve(repoPath, ".dora", "macro.json"));
}

export function loadIdentity(repoPath: string): IdentityCache | null {
  return readJson<IdentityCache>(resolve(repoPath, ".dora", "repo-identity.json"));
}

export function subsystemForSymbol(macro: MacroCache | null, symbolId: number): MacroSub | null {
  if (!macro) return null;
  for (const sub of macro.subsystems) {
    if (sub.members.some((m) => m.id === symbolId)) return sub;
  }
  return null;
}

export function subsystemForFile(macro: MacroCache | null, filePath: string): MacroSub | null {
  if (!macro) return null;
  let best: { sub: MacroSub; n: number } | null = null;
  for (const sub of macro.subsystems) {
    const n = sub.members.filter((m) => m.filePath === filePath).length;
    if (n > 0 && (!best || n > best.n)) best = { sub, n };
  }
  return best?.sub ?? null;
}
