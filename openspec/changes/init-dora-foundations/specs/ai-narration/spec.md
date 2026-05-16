## ADDED Requirements

### Requirement: Narration is graph-grounded
Every narration request SHALL include, in its prompt, the exact source span being explained plus its immediate callers/callees from the call graph; the system SHALL NOT request a narration without a resolved span.

#### Scenario: Narrating a function
- **WHEN** a user requests narration for symbol `f`
- **THEN** the prompt SHALL contain `f`'s source span, the names and signatures of its direct callers and callees, and the enclosing module summary if available.

#### Scenario: Narration request with missing span
- **WHEN** an internal caller requests narration without a resolved span
- **THEN** the system SHALL refuse the request and return a structured error.

### Requirement: No-claims-outside-span contract
The narration prompt SHALL instruct the model to limit claims to what is visible in the provided span, and the system SHALL post-check the response for compliance.

#### Scenario: Compliant narration
- **WHEN** the model returns a narration whose statements can each be supported by the span or graph context
- **THEN** the system SHALL return the narration to the caller.

#### Scenario: Non-compliant narration
- **WHEN** the model's response makes a claim about a symbol or behavior not present in the span or its provided neighborhood
- **THEN** the system SHALL retry once with a stricter prompt, and on second failure SHALL return a degraded narration containing only the function signature and a "could not verify a full explanation" notice.

### Requirement: Cited line ranges
Every narration SHALL cite at least one line range within the span being explained; citations SHALL be machine-checkable.

#### Scenario: Valid citation
- **WHEN** the model returns a narration containing a citation `file.ts:14-22`
- **THEN** the system SHALL verify the file exists, the line range is within the span's range, and the cited text matches the source content.

#### Scenario: Bogus citation
- **WHEN** a citation references a file, line range, or text that does not exist
- **THEN** the system SHALL treat the response as non-compliant and follow the retry-then-degrade flow.

### Requirement: Narration cache keyed by code hash
Narrations SHALL be cached against `(stepOrSymbolId, contentHash, modelId, promptVersion)` and SHALL be invalidated when any component changes.

#### Scenario: Cache hit on unchanged code
- **WHEN** narration is requested for an unchanged span
- **THEN** the system SHALL return the cached narration without calling the LLM.

#### Scenario: Cache miss after code edit
- **WHEN** the underlying span's content hash changes
- **THEN** the cache entry SHALL be invalidated and the next request SHALL fetch a fresh narration.

### Requirement: Pluggable LLM provider
The narration subsystem SHALL access the LLM through a provider interface; the default provider SHALL be Anthropic Claude and SHALL be replaceable by configuration without code changes.

#### Scenario: Switching to a local model
- **WHEN** a user sets `provider: ollama` and a model name in the Dora config
- **THEN** narration requests SHALL be routed through the Ollama provider with no other change required.

### Requirement: Pre-send privacy preview
Before the first outbound narration call in a session, the system SHALL show the user the exact payload to be sent and require confirmation; the user MAY suppress further prompts for the current repo.

#### Scenario: First call in session
- **WHEN** narration would trigger the first outbound LLM call of the session
- **THEN** the UI/CLI SHALL display the payload and block until the user confirms.

#### Scenario: Suppressed prompts
- **WHEN** the user has previously selected "don't ask again for this repo"
- **THEN** subsequent narration calls SHALL proceed without re-prompting until the user clears the preference.
