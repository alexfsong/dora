import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { NarrationStatus } from "./narrate.js";

export interface NarrationCacheKey {
  readonly stepOrSymbolId: string;
  readonly contentHash: string;
  readonly modelId: string;
  readonly promptVersion: string;
}

export interface NarrationCacheRow extends NarrationCacheKey {
  readonly narration: string;
  readonly status: NarrationStatus;
  readonly createdAt: number;
}

export function hashContent(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function getNarration(
  db: DatabaseSync,
  key: NarrationCacheKey
): NarrationCacheRow | null {
  const row = db
    .prepare(
      `SELECT step_or_symbol_id, content_hash, model_id, prompt_version,
              narration, status, created_at
         FROM narration_cache
        WHERE step_or_symbol_id = ?
          AND content_hash      = ?
          AND model_id          = ?
          AND prompt_version    = ?`
    )
    .get(key.stepOrSymbolId, key.contentHash, key.modelId, key.promptVersion) as
    | {
        step_or_symbol_id: string;
        content_hash: string;
        model_id: string;
        prompt_version: string;
        narration: string;
        status: string;
        created_at: number;
      }
    | undefined;
  if (!row) return null;
  const status: NarrationStatus = row.status === "degraded" ? "degraded" : "verified";
  return {
    stepOrSymbolId: row.step_or_symbol_id,
    contentHash: row.content_hash,
    modelId: row.model_id,
    promptVersion: row.prompt_version,
    narration: row.narration,
    status,
    createdAt: row.created_at,
  };
}

export function putNarration(
  db: DatabaseSync,
  key: NarrationCacheKey,
  narration: string,
  status: NarrationStatus,
  now: number = Date.now()
): void {
  db.prepare(
    `INSERT INTO narration_cache
       (step_or_symbol_id, content_hash, model_id, prompt_version, narration, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(step_or_symbol_id, content_hash, model_id, prompt_version)
       DO UPDATE SET narration = excluded.narration,
                     status    = excluded.status,
                     created_at = excluded.created_at`
  ).run(
    key.stepOrSymbolId,
    key.contentHash,
    key.modelId,
    key.promptVersion,
    narration,
    status,
    now
  );
}

export function clearNarrationCache(db: DatabaseSync, stepOrSymbolId?: string): number {
  const stmt = stepOrSymbolId
    ? db.prepare(`DELETE FROM narration_cache WHERE step_or_symbol_id = ?`)
    : db.prepare(`DELETE FROM narration_cache`);
  const result = stepOrSymbolId ? stmt.run(stepOrSymbolId) : stmt.run();
  return Number(result.changes);
}

export function retireStepId(
  db: DatabaseSync,
  id: string,
  reason: string,
  now: number = Date.now()
): void {
  db.prepare(
    `INSERT INTO retired_step_ids (id, retired_at, reason)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO NOTHING`
  ).run(id, now, reason);
}

export function isRetiredStepId(db: DatabaseSync, id: string): boolean {
  const row = db
    .prepare(`SELECT 1 AS hit FROM retired_step_ids WHERE id = ?`)
    .get(id) as { hit: number } | undefined;
  return !!row;
}
