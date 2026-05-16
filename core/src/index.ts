export const CORE_VERSION = "0.0.0";

export { SCHEMA_VERSION } from "./db/schema.js";
export { openCodeIndex, type CodeIndex, type OpenOptions } from "./db/open.js";
export { runMigrations, readSchemaVersion, SchemaVersionError } from "./db/migrations.js";
export { f32Blob, blobToF32, ensureVecTable } from "./vec/blob.js";
export { sha256OfFile, sha256OfBuffer, diffHashes, type FileHashDiff } from "./repo/hash.js";
export {
  discoverRepo,
  findGitRoot,
  type DiscoveryOptions,
  type DiscoveryResult,
} from "./repo/discover.js";
export * from "./graph/index.js";
export * from "./walkthrough/index.js";
