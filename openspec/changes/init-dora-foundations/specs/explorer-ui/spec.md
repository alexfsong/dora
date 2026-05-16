## ADDED Requirements

### Requirement: Zoomable C4-style map
The UI SHALL present the CodeIndex as a map with four navigable levels — System, Module, Component, Code — and SHALL allow the user to zoom in and out along a parent/child hierarchy.

#### Scenario: Default landing view
- **WHEN** a user opens the UI for an indexed repo
- **THEN** the System (L1) view SHALL render with module clusters as nodes, external services as edges, and a summary panel.

#### Scenario: Zoom into a module
- **WHEN** the user double-clicks a module node
- **THEN** the view SHALL transition to the Module (L2) view scoped to that cluster, showing its top components by importance.

### Requirement: Click-to-source
Every node and step in the UI SHALL be clickable; clicking SHALL reveal the corresponding source span in a side panel with syntax-highlighted code and line numbers.

#### Scenario: Clicking a function node
- **WHEN** the user clicks a function node at L3 or L4
- **THEN** the side panel SHALL show the function's source code with its file path and start/end lines.

#### Scenario: Citation click in narration
- **WHEN** the user clicks a citation in a narration panel
- **THEN** the side panel SHALL scroll to the cited line range and highlight it.

### Requirement: Walkthrough player
The UI SHALL provide a stepper that plays back a walkthrough one step at a time, showing each step's narration alongside its source span.

#### Scenario: Stepping forward
- **WHEN** the user clicks "next step"
- **THEN** the UI SHALL advance to the next step, update the source panel to that step's span, and render the cached or freshly fetched narration.

#### Scenario: Inferred-edge badge
- **WHEN** the active step traverses an `inferred` edge
- **THEN** the UI SHALL display a visible "inferred" badge with a tooltip listing candidate targets.

### Requirement: Selectable mental-model views
The UI SHALL provide a view switcher exposing at minimum these lenses over the same CodeIndex: C4 zoom (default), entry-point list, adapter-rooted dispatch DAG, call graph, and module/import graph. Switching views SHALL NOT trigger a re-index.

#### Scenario: Switch from C4 to call graph
- **WHEN** the user selects "Call graph" from the view switcher
- **THEN** the UI SHALL render resolved call edges from the current scope with `static` and `inferred` edges visually distinguished, without invoking the indexer.

#### Scenario: Adapter DAG for a framework app
- **WHEN** the indexed repo contains a framework adapter with multiple entry points and the user selects "Dispatch DAG"
- **THEN** the UI SHALL render the virtual adapter root with edges to each entry-point walkthrough root, and clicking a child SHALL open that walkthrough in the player.

#### Scenario: Entry-point list
- **WHEN** the user selects "Entry points"
- **THEN** the UI SHALL render a flat list of detected entry points grouped by kind (route, CLI, main, exported handler) with click-through to the corresponding walkthrough.

### Requirement: AI chat scoped to current node
The UI SHALL offer a chat affordance at every node and step whose context is restricted to the current span plus its graph neighborhood.

#### Scenario: Asking a question about a function
- **WHEN** the user types a question while viewing a function step
- **THEN** the resulting LLM call SHALL include only that function's span and immediate neighborhood from the graph, and the response SHALL include citations.

### Requirement: Local-only network surface
The UI SHALL be served from `127.0.0.1` on a local port, SHALL NOT bind to a non-loopback address by default, and SHALL display the active LLM provider and outbound call counter in a footer.

#### Scenario: Default bind
- **WHEN** the user runs `dora serve`
- **THEN** the HTTP server SHALL bind only to `127.0.0.1` and reject requests from other origins.

#### Scenario: Outbound call counter
- **WHEN** the system has made N narration calls in the current session
- **THEN** the UI footer SHALL display `LLM calls: N (provider: <name>)`.

### Requirement: Stale-narration indicator
When a step's narration is older than the current span content hash, the UI SHALL display a "stale" badge with a refresh action.

#### Scenario: Code edited after narration cached
- **WHEN** the underlying span's content hash differs from the narration's cached hash
- **THEN** the step SHALL render a "stale" badge and the refresh action SHALL trigger a fresh narration on click.
