import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkCitations, extractCitations } from "@dora/llm";

export interface HallucinationCase {
  readonly id: string;
  readonly fixture: string;
  readonly span: {
    readonly filePath: string;
    readonly startLine: number;
    readonly endLine: number;
  };
  readonly scripted: string;
  readonly expected: string[];
  readonly forbidden: string[];
  readonly mustCiteSpan: boolean;
}

export interface HallucinationFailure {
  readonly caseId: string;
  readonly reason: "missing-phrase" | "forbidden-phrase" | "missing-citation" | "bad-citation";
  readonly detail: string;
}

export interface HallucinationResult {
  readonly total: number;
  readonly passed: number;
  readonly failures: HallucinationFailure[];
}

function loadFixtureSpan(fixture: string, span: HallucinationCase["span"]): string {
  const abs = resolve(import.meta.dirname, "../../test-fixtures", fixture, span.filePath);
  const lines = readFileSync(abs, "utf8").split("\n");
  const lo = Math.max(1, span.startLine);
  const hi = Math.min(lines.length, span.endLine);
  return lines.slice(lo - 1, hi).join("\n");
}

export async function runHallucination(cases: HallucinationCase[]): Promise<HallucinationResult> {
  const failures: HallucinationFailure[] = [];
  let passed = 0;

  for (const c of cases) {
    const text = loadFixtureSpan(c.fixture, c.span);
    let caseOk = true;

    for (const phrase of c.expected) {
      if (!c.scripted.includes(phrase)) {
        failures.push({
          caseId: c.id,
          reason: "missing-phrase",
          detail: `expected "${phrase}" in narration`,
        });
        caseOk = false;
      }
    }
    for (const phrase of c.forbidden) {
      if (c.scripted.includes(phrase)) {
        failures.push({
          caseId: c.id,
          reason: "forbidden-phrase",
          detail: `forbidden "${phrase}" present`,
        });
        caseOk = false;
      }
    }

    if (c.mustCiteSpan) {
      const cites = extractCitations(c.scripted);
      const overlap = cites.some(
        (cit) =>
          cit.filePath === c.span.filePath &&
          cit.startLine <= c.span.endLine &&
          cit.endLine >= c.span.startLine
      );
      if (!overlap) {
        failures.push({
          caseId: c.id,
          reason: "missing-citation",
          detail: `expected a citation overlapping ${c.span.filePath}:${c.span.startLine}-${c.span.endLine}`,
        });
        caseOk = false;
      } else {
        const fixtureRoot = resolve(import.meta.dirname, "../../test-fixtures", c.fixture);
        const check = checkCitations(
          c.scripted,
          {
            filePath: c.span.filePath,
            startLine: c.span.startLine,
            endLine: c.span.endLine,
            text,
          },
          { resolvePath: (p: string) => resolve(fixtureRoot, p) }
        );
        if (!check.ok) {
          failures.push({
            caseId: c.id,
            reason: "bad-citation",
            detail:
              `citation failed verification: ` +
              check.failures
                .map(
                  (f) =>
                    `${f.citation.filePath}:${f.citation.startLine}-${f.citation.endLine}(${f.reason})`
                )
                .join(", "),
          });
          caseOk = false;
        }
      }
    }

    if (caseOk) passed += 1;
  }

  return { total: cases.length, passed, failures };
}
