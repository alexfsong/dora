import type { Fixture, FixtureResult, NarrationOutcome, ScoreFailure } from "./types.js";

function citationMatchesPath(cit: { path: string }, expected: string): boolean {
  return cit.path === expected || cit.path.endsWith(`/${expected}`);
}

export function scoreFixture(fixture: Fixture, outcome: NarrationOutcome): FixtureResult {
  const failures: ScoreFailure[] = [];

  if (outcome.transportError) {
    failures.push({ kind: "transport", detail: outcome.transportError });
    return { fixture, outcome, passed: false, failures };
  }

  if (outcome.status !== fixture.expect.status) {
    failures.push({
      kind: "wrong-status",
      detail: `expected ${fixture.expect.status}, got ${outcome.status}${outcome.degradedReason ? ` (${outcome.degradedReason})` : ""}`,
    });
  }

  for (const m of fixture.expect.mustCite ?? []) {
    const ok = outcome.citations.some((c) => citationMatchesPath(c, m.path));
    if (!ok) failures.push({ kind: "missing-cite", detail: `expected citation to ${m.path}` });
  }

  for (const m of fixture.expect.mustNotCite ?? []) {
    const hit = outcome.citations.find((c) => citationMatchesPath(c, m.path));
    if (hit) {
      failures.push({
        kind: "forbidden-cite",
        detail: `must-not-cite ${m.path}, got ${hit.path}:${hit.startLine}-${hit.endLine}`,
      });
    }
  }

  const lowered = outcome.text.toLowerCase();
  for (const phrase of fixture.expect.mustMention ?? []) {
    if (!lowered.includes(phrase.toLowerCase())) {
      failures.push({ kind: "missing-mention", detail: `expected text to mention "${phrase}"` });
    }
  }

  return { fixture, outcome, passed: failures.length === 0, failures };
}
