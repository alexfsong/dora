## ADDED Requirements

### Requirement: `dora index` command
The CLI SHALL provide `dora index <path>` that builds or updates the CodeIndex at `<path>/.dora/index.db` and prints a summary on completion.

#### Scenario: Successful index
- **WHEN** the user runs `dora index .` in a supported repo
- **THEN** the command SHALL exit 0 and print the number of files parsed, symbols indexed, edges produced, and elapsed time.

#### Scenario: Non-zero exit on hard failure
- **WHEN** indexing fails (e.g., schema-mismatch, unreadable path)
- **THEN** the command SHALL exit non-zero with a structured error message on stderr.

### Requirement: `dora serve` command
The CLI SHALL provide `dora serve [--port <n>] [--no-open]` that starts the local HTTP API and, by default, opens the user's browser to the UI.

#### Scenario: Default serve
- **WHEN** the user runs `dora serve`
- **THEN** the command SHALL start the server on an available port on `127.0.0.1`, print the URL, and open the browser to it.

#### Scenario: Headless serve
- **WHEN** the user runs `dora serve --no-open`
- **THEN** the command SHALL start the server and print the URL but SHALL NOT open a browser.

### Requirement: `dora walkthrough` command
The CLI SHALL provide `dora walkthrough <symbol> [--depth N] [--format markdown|json]` that prints a walkthrough rooted at the given symbol.

#### Scenario: Markdown walkthrough
- **WHEN** the user runs `dora walkthrough main --format markdown`
- **THEN** the command SHALL print a markdown document with one section per step and exit 0.

#### Scenario: Unknown symbol
- **WHEN** the requested symbol cannot be resolved in the CodeIndex
- **THEN** the command SHALL exit non-zero, list closest-matching symbol names, and suggest `dora index` if the index appears stale.

### Requirement: `dora explain` command
The CLI SHALL provide `dora explain <symbol-or-path>` that prints an AI narration for the targeted span, subject to the same privacy preview as the UI.

#### Scenario: First explain in session prompts preview
- **WHEN** `dora explain` is run for the first time in a session
- **THEN** the CLI SHALL show the outbound payload and prompt for confirmation before sending.

### Requirement: Configuration file
The CLI SHALL read configuration from `<repo>/.dora/config.yaml` if present, then `~/.config/dora/config.yaml`, with the per-repo file overriding the user-level file.

#### Scenario: Per-repo override
- **WHEN** a per-repo config sets `llm.provider: ollama` and the user config sets `llm.provider: anthropic`
- **THEN** Dora SHALL use the Ollama provider for that repo.

#### Scenario: Missing config
- **WHEN** no config file exists
- **THEN** Dora SHALL use built-in defaults and SHALL NOT fail.

### Requirement: Single-binary feel
The CLI, server, and UI assets SHALL be installable via a single `npm install -g dora` (or equivalent) and SHALL run without requiring users to start additional services.

#### Scenario: Fresh machine install
- **WHEN** a user installs Dora on a machine that has Node.js but no other Dora-related software
- **THEN** `dora index` and `dora serve` SHALL succeed without further setup, downloading any required tree-sitter binaries or LSP servers on first use.
