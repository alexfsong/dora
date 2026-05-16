## ADDED Requirements

### Requirement: Symbol, call, and import graphs
The system SHALL expose three derived graphs over the CodeIndex: a symbol graph (definitions and references), a call graph (caller → callee edges between functions/methods), and an import/module graph (file → file by static import).

#### Scenario: Querying callers of a function
- **WHEN** a consumer queries `callersOf(symbolId)`
- **THEN** the system SHALL return all caller symbols with their call-site spans and the resolution kind (`static` or `inferred`).

#### Scenario: Module-level import graph
- **WHEN** a consumer queries the import graph
- **THEN** the system SHALL return one node per file and directed edges for each static import or `require()`.

### Requirement: PageRank-based importance scoring
The system SHALL compute a PageRank score over the symbol graph and SHALL persist it per symbol; scores SHALL be recomputable on demand.

#### Scenario: Importance survives reindex
- **WHEN** a user re-indexes a repo
- **THEN** importance scores SHALL be recomputed and stored, and downstream consumers SHALL see the updated values.

#### Scenario: Stopword down-weighting
- **WHEN** a symbol's name matches a configured stopword (e.g., `log`, `debug`, `__init__`)
- **THEN** its score SHALL be down-weighted before persistence.

### Requirement: Entry-point detection
The system SHALL identify entry points as candidates for walkthrough roots, using language-specific heuristics and the import graph.

#### Scenario: Python `if __name__ == "__main__"`
- **WHEN** a Python module has a top-level `if __name__ == "__main__"` block
- **THEN** that block's enclosing module SHALL be marked as an entry point.

#### Scenario: Go `func main`
- **WHEN** a Go package declares `func main()` in `package main`
- **THEN** that function SHALL be marked as an entry point.

#### Scenario: HTTP handlers as entry points
- **WHEN** a function is registered as an HTTP handler via a recognized framework (Express, FastAPI, Flask, net/http, Next.js page/route exports)
- **THEN** that function SHALL be marked as an entry point with the framework noted in metadata.

### Requirement: Module clustering for L2 abstraction
The system SHALL cluster files into modules using community detection over the import graph, biased by filesystem hierarchy as a prior.

#### Scenario: Folder-aligned cluster
- **WHEN** files under `src/auth/` all import each other and are imported sparsely from outside
- **THEN** they SHALL be grouped into a single module cluster labeled by a derived name (e.g., `auth`).

#### Scenario: Cross-folder cluster
- **WHEN** files in different folders form a tightly connected import subgraph
- **THEN** the clustering SHALL still group them and the cluster label SHALL be derived from the highest-PageRank symbol in the cluster.

### Requirement: Edge provenance
Every edge in the call graph SHALL be labeled with its resolution kind: `static` (resolved by AST and/or LSP with certainty) or `inferred` (resolved heuristically — e.g., dynamic dispatch, duck-typed call, interface method).

#### Scenario: Static method call
- **WHEN** a function `f` directly calls `g` by name and LSP resolves `g`'s definition
- **THEN** the edge `f → g` SHALL be marked `static`.

#### Scenario: Inferred dispatch
- **WHEN** a call target is a method on an interface and the concrete implementation cannot be uniquely resolved
- **THEN** the edge SHALL be marked `inferred` with a list of candidate implementations.
