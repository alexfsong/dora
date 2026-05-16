## ADDED Requirements

### Requirement: Walkthrough is a deterministic graph traversal
For a given entry-point symbol, the system SHALL generate a walkthrough whose ordered steps are a deterministic function of the call graph, the PageRank scores, and the configured depth and importance thresholds.

#### Scenario: Same input, same output
- **WHEN** a walkthrough is generated twice for the same entry point against an unchanged CodeIndex
- **THEN** the produced step list SHALL be identical in order, IDs, and span targets.

#### Scenario: Depth budget enforced
- **WHEN** a walkthrough request specifies `maxDepth=N`
- **THEN** no step SHALL correspond to a call site whose distance from the entry point exceeds `N`.

### Requirement: Stable step IDs
Each step SHALL have an ID derived from `hash(entryPointSymbolId || callPathSymbolIds)` so that step identity survives reindexing as long as the underlying call path exists.

#### Scenario: Re-indexing preserves IDs for unchanged paths
- **WHEN** a repo is re-indexed and the call path is unchanged
- **THEN** the corresponding walkthrough step SHALL retain its prior ID.

#### Scenario: Path change invalidates ID
- **WHEN** a function is renamed such that its symbol ID changes
- **THEN** steps whose path includes that symbol SHALL receive new IDs and the old IDs SHALL be marked retired in the index.

### Requirement: Multi-level steps
Walkthroughs SHALL operate at a requested abstraction level: System (L1), Module (L2), Component (L3), or Code (L4); steps SHALL reference the corresponding graph node and span scope.

#### Scenario: Zoom from module to code
- **WHEN** a user requests "zoom into step S" where S is an L2 (module) step
- **THEN** the system SHALL produce a child walkthrough at L3 whose entry is the highest-PageRank symbol in that module's entry surface.

#### Scenario: Code-level step span
- **WHEN** a step is at L4
- **THEN** its span SHALL be the function body in the source file with start and end line numbers.

### Requirement: Importance pruning
The system SHALL prune steps whose target symbol's PageRank importance falls below a configurable threshold, except along paths to an explicitly pinned target.

#### Scenario: Logger calls pruned by default
- **WHEN** the call graph contains edges to a logger function with low importance
- **THEN** those steps SHALL be excluded from the default walkthrough.

#### Scenario: Pinned destination overrides pruning
- **WHEN** the user pins symbol X as a destination
- **THEN** the walkthrough SHALL include the shortest path from entry point to X regardless of pruning thresholds along that path.

### Requirement: Inferred-edge transparency
A walkthrough step traversing an `inferred` edge SHALL be flagged as such in its metadata.

#### Scenario: Step over interface dispatch
- **WHEN** a step's edge resolution is `inferred`
- **THEN** the step's metadata SHALL include `resolution: "inferred"` and the list of candidate concrete targets considered.

### Requirement: One walkthrough per detected entry point
The system SHALL produce a distinct walkthrough for each entry point detected by `code-graph` (e.g., HTTP route handlers, CLI commands, exported library entries, `main` functions). No walkthrough SHALL conflate multiple entry points into a single root.

#### Scenario: Web app with N route handlers
- **WHEN** a repo is indexed and `code-graph` reports N route-handler entry points
- **THEN** the walkthrough engine SHALL expose N walkthroughs, each rooted at one handler symbol with its own stable ID.

#### Scenario: CLI program with one main
- **WHEN** a repo contains a single `main`-style entry point
- **THEN** the walkthrough engine SHALL expose exactly one walkthrough rooted at that symbol.

### Requirement: Adapter-rooted dispatch surface
When `code-graph` identifies a framework adapter (e.g., a router, dispatcher, mux) that fans out to multiple entry points, the engine SHALL emit a virtual root node whose children are the per-entry-point walkthrough roots, enabling a UI to render the dispatch surface as a DAG without re-indexing.

#### Scenario: Flask app with multiple routes
- **WHEN** a Flask app exposes 5 routes registered against a single application object
- **THEN** the engine SHALL emit a virtual root keyed `adapter:<framework>:<symbolId>` with 5 child references to the per-route walkthroughs, and the virtual root SHALL NOT itself carry a source span.

### Requirement: Markdown export
The system SHALL be able to render any walkthrough as a stand-alone markdown document containing each step's title, span citation (file path + line range), and narration when available.

#### Scenario: Export a walkthrough
- **WHEN** a user runs `dora walkthrough <symbol> --format markdown`
- **THEN** the system SHALL print a markdown document with one section per step including code-fenced excerpts.
