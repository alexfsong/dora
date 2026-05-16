## ADDED Requirements

### Requirement: Local repository ingestion
The system SHALL accept a path to a local git working tree and produce a persistent CodeIndex artifact under `<repo>/.dora/index.db` without modifying any tracked file in the target repo.

#### Scenario: First ingestion of a clean repo
- **WHEN** a user runs `dora index <path>` on a repo that has no `.dora/` directory
- **THEN** the system creates `<path>/.dora/index.db`, leaves the working tree otherwise untouched, and exits 0 with a summary of files parsed, symbols indexed, and total time.

#### Scenario: Re-ingestion picks up changed files only
- **WHEN** a user re-runs `dora index <path>` after editing a subset of files
- **THEN** the system re-parses only files whose content hash changed since the previous index and invalidates dependent graph edges and narration cache entries.

#### Scenario: Repo without git
- **WHEN** the target path is not inside a git working tree
- **THEN** the system SHALL warn and proceed using filesystem hashes for change detection, but SHALL NOT abort.

### Requirement: Multi-language parse coverage
The system SHALL parse Python, TypeScript, JavaScript, and Go source files using tree-sitter grammars and SHALL surface unparsable files in a structured ingestion report.

#### Scenario: Mixed-language repo
- **WHEN** the repo contains `.py`, `.ts`, `.tsx`, `.js`, `.jsx`, and `.go` files
- **THEN** each file SHALL be parsed by its language's tree-sitter grammar and contribute symbols, references, and spans to the index.

#### Scenario: Unsupported language file
- **WHEN** the repo contains a file in an unsupported language (e.g., `.rs`)
- **THEN** the file SHALL be recorded in the index as `unsupported` with its path and SHALL NOT block ingestion.

#### Scenario: Syntax-broken file
- **WHEN** a source file fails to parse
- **THEN** the system SHALL record the file's path and a parse-error excerpt in the ingestion report and continue with remaining files.

### Requirement: LSP-assisted symbol resolution
For each supported language present in the repo, the system SHALL start a language server (pyright, tsserver, gopls) and use it to resolve cross-file symbol references that tree-sitter alone cannot resolve.

#### Scenario: TypeScript re-export chain
- **WHEN** symbol `A` is exported from `a.ts` via a barrel `index.ts` and imported into `b.ts`
- **THEN** the index SHALL record a reference edge from `b.ts` directly to the definition in `a.ts`.

#### Scenario: LSP unavailable
- **WHEN** a required language server cannot be started
- **THEN** the system SHALL fall back to tree-sitter-only resolution for that language, mark affected edges as `inferred`, and emit a warning in the ingestion report.

### Requirement: CodeIndex schema stability
The CodeIndex SHALL store, at minimum: files (path, content hash, language), symbols (id, kind, name, parent, span), edges (from-symbol, to-symbol, kind, resolution: `static` | `inferred`), and embeddings (symbol id, vector, model id).

#### Scenario: Reading a CodeIndex from a previous run
- **WHEN** a Dora process opens an existing `index.db`
- **THEN** it SHALL be able to read files, symbols, edges, and embeddings without re-parsing, provided the schema version matches.

#### Scenario: Schema version mismatch
- **WHEN** the on-disk schema version is older than the CLI's
- **THEN** the system SHALL refuse to read, print an upgrade message, and exit non-zero rather than risk corrupting data.

### Requirement: Ignore rules honored
The system SHALL respect `.gitignore` and an optional `.doraignore` when selecting files to ingest.

#### Scenario: gitignored file excluded
- **WHEN** a file path matches a `.gitignore` rule
- **THEN** it SHALL NOT appear in the CodeIndex and SHALL NOT be parsed.

#### Scenario: .doraignore overrides
- **WHEN** a file is tracked by git but matches `.doraignore`
- **THEN** it SHALL be excluded from the index.
