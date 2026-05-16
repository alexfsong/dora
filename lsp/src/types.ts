export type LspLanguage = "python" | "typescript" | "go";

export interface LspSpan {
  readonly startLine: number;
  readonly startCol: number;
  readonly endLine: number;
  readonly endCol: number;
}

export interface LspLocation {
  readonly path: string;
  readonly span: LspSpan;
}

export type LspErrorCode =
  | "BINARY_NOT_FOUND"
  | "INSTALL_FAILED"
  | "INIT_FAILED"
  | "REQUEST_FAILED"
  | "SERVER_CRASHED"
  | "TIMEOUT"
  | "DISPOSED";

export class LspError extends Error {
  constructor(
    readonly code: LspErrorCode,
    message: string,
    override readonly cause?: unknown
  ) {
    super(message);
    this.name = "LspError";
  }
}

export type EdgeResolution = "static" | "inferred";

export interface ResolvedEdge {
  readonly to: LspLocation;
  readonly resolution: EdgeResolution;
}
