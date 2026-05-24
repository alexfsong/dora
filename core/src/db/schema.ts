export const SCHEMA_VERSION = 3;

export const DDL_V1 = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  id              INTEGER PRIMARY KEY,
  path            TEXT NOT NULL UNIQUE,
  content_hash    TEXT NOT NULL,
  language        TEXT NOT NULL,
  byte_size       INTEGER NOT NULL,
  last_indexed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_files_language ON files(language);

CREATE TABLE IF NOT EXISTS symbols (
  id          INTEGER PRIMARY KEY,
  file_id     INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  parent_id   INTEGER REFERENCES symbols(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  fq_name     TEXT NOT NULL,
  start_line  INTEGER NOT NULL,
  start_col   INTEGER NOT NULL,
  end_line    INTEGER NOT NULL,
  end_col     INTEGER NOT NULL,
  byte_start  INTEGER NOT NULL,
  byte_end    INTEGER NOT NULL,
  doc_comment TEXT
);
CREATE INDEX IF NOT EXISTS idx_symbols_file   ON symbols(file_id);
CREATE INDEX IF NOT EXISTS idx_symbols_name   ON symbols(name);
CREATE INDEX IF NOT EXISTS idx_symbols_fq     ON symbols(fq_name);
CREATE INDEX IF NOT EXISTS idx_symbols_parent ON symbols(parent_id);

CREATE TABLE IF NOT EXISTS edges (
  id                 INTEGER PRIMARY KEY,
  from_symbol_id     INTEGER NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  to_symbol_id       INTEGER NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  kind               TEXT NOT NULL,
  resolution         TEXT NOT NULL,
  site_file_id       INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  site_start_line    INTEGER NOT NULL,
  site_start_col     INTEGER NOT NULL,
  site_end_line      INTEGER NOT NULL,
  site_end_col       INTEGER NOT NULL,
  candidate_targets  TEXT
);
CREATE INDEX IF NOT EXISTS idx_edges_from ON edges(from_symbol_id);
CREATE INDEX IF NOT EXISTS idx_edges_to   ON edges(to_symbol_id);
CREATE INDEX IF NOT EXISTS idx_edges_kind ON edges(kind);

CREATE TABLE IF NOT EXISTS ingestion_reports (
  id         INTEGER PRIMARY KEY,
  run_id     TEXT NOT NULL,
  file_path  TEXT,
  level      TEXT NOT NULL,
  category   TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_run ON ingestion_reports(run_id);

CREATE TABLE IF NOT EXISTS embedding_index (
  vec_rowid    INTEGER PRIMARY KEY,
  symbol_id    INTEGER NOT NULL UNIQUE REFERENCES symbols(id) ON DELETE CASCADE,
  model_id     TEXT NOT NULL,
  content_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_embedding_index_symbol ON embedding_index(symbol_id);
CREATE INDEX IF NOT EXISTS idx_embedding_index_model  ON embedding_index(model_id);

CREATE TABLE IF NOT EXISTS pagerank_scores (
  symbol_id INTEGER PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  score     REAL NOT NULL,
  run_id    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pagerank_score ON pagerank_scores(score DESC);

CREATE TABLE IF NOT EXISTS communities (
  symbol_id    INTEGER PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  community_id INTEGER NOT NULL,
  run_id       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_communities_id ON communities(community_id);

CREATE TABLE IF NOT EXISTS entry_points (
  symbol_id INTEGER PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL,
  source    TEXT NOT NULL,
  framework TEXT,
  run_id    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entry_points_kind ON entry_points(kind);
`;

export const DDL_V2 = `
CREATE TABLE IF NOT EXISTS narration_cache (
  step_or_symbol_id TEXT NOT NULL,
  content_hash      TEXT NOT NULL,
  model_id          TEXT NOT NULL,
  prompt_version    TEXT NOT NULL,
  narration         TEXT NOT NULL,
  status            TEXT NOT NULL,
  created_at        INTEGER NOT NULL,
  PRIMARY KEY (step_or_symbol_id, content_hash, model_id, prompt_version)
);
CREATE INDEX IF NOT EXISTS idx_narration_cache_id ON narration_cache(step_or_symbol_id);

CREATE TABLE IF NOT EXISTS retired_step_ids (
  id          TEXT PRIMARY KEY,
  retired_at  INTEGER NOT NULL,
  reason      TEXT NOT NULL
);
`;

export const DDL_V3_ADD_DOC_COMMENT = `ALTER TABLE symbols ADD COLUMN doc_comment TEXT;`;
