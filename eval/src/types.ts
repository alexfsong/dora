export interface ExpectCite {
  readonly path: string;
}

export interface FixtureExpect {
  readonly status: "verified" | "degraded";
  readonly mustCite?: ReadonlyArray<ExpectCite>;
  readonly mustNotCite?: ReadonlyArray<ExpectCite>;
  readonly mustMention?: ReadonlyArray<string>;
}

export interface FixtureSpan {
  readonly filePath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
}

export interface Fixture {
  readonly id: string;
  readonly bucket: string;
  readonly stepOrSymbolId: string;
  readonly span: FixtureSpan;
  readonly expect: FixtureExpect;
}

export interface NarrationOutcome {
  readonly text: string;
  readonly status: string;
  readonly degradedReason?: string;
  readonly citations: ReadonlyArray<{ path: string; startLine: number; endLine: number }>;
  readonly failures?: ReadonlyArray<{
    reason: string;
    path: string;
    startLine: number;
    endLine: number;
  }>;
  readonly attempts?: number;
  readonly modelId?: string;
  readonly promptVersion?: string;
  readonly elapsedMs: number;
  readonly transportError?: string;
}

export interface ScoreFailure {
  readonly kind:
    | "wrong-status"
    | "missing-cite"
    | "forbidden-cite"
    | "missing-mention"
    | "transport";
  readonly detail: string;
}

export interface FixtureResult {
  readonly fixture: Fixture;
  readonly outcome: NarrationOutcome;
  readonly passed: boolean;
  readonly failures: ReadonlyArray<ScoreFailure>;
}

export interface EvalReport {
  readonly generatedAt: string;
  readonly serverUrl: string;
  readonly repoPath: string;
  readonly total: number;
  readonly passed: number;
  readonly byBucket: Record<string, { total: number; passed: number }>;
  readonly results: ReadonlyArray<FixtureResult>;
}
