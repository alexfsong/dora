import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { indexFixture } from "./index-fixture.js";

export interface LabeledEdge {
  readonly fromFile: string;
  readonly fromName: string;
  readonly toFile: string;
  readonly toName: string;
}

export interface AccuracyResult {
  readonly fixture: string;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
  readonly missing: LabeledEdge[];
}

function labelKey(e: LabeledEdge): string {
  return `${e.fromFile}::${e.fromName}->${e.toFile}::${e.toName}`;
}

export async function runAccuracy(fixture: string): Promise<AccuracyResult> {
  const labelsPath = resolve(import.meta.dirname, "../../bench/labels", `${fixture}.json`);
  const labels = JSON.parse(readFileSync(labelsPath, "utf8")) as {
    fixture: string;
    callEdges: LabeledEdge[];
  };
  const { db, close } = await indexFixture(fixture);
  try {
    const rows = db
      .prepare(
        `SELECT sf.path AS from_path, ss.name AS from_name,
                tf.path AS to_path,   ts.name AS to_name
           FROM edges e
           JOIN symbols ss ON ss.id = e.from_symbol_id
           JOIN symbols ts ON ts.id = e.to_symbol_id
           JOIN files sf ON sf.id = ss.file_id
           JOIN files tf ON tf.id = ts.file_id
          WHERE e.kind = 'call'`
      )
      .all() as { from_path: string; from_name: string; to_path: string; to_name: string }[];

    const indexEdges = new Set(
      rows.map((r) =>
        labelKey({
          fromFile: r.from_path,
          fromName: r.from_name,
          toFile: r.to_path,
          toName: r.to_name,
        })
      )
    );

    const labelSet = new Set(labels.callEdges.map(labelKey));
    let tp = 0;
    const missing: LabeledEdge[] = [];
    for (const e of labels.callEdges) {
      if (indexEdges.has(labelKey(e))) tp += 1;
      else missing.push(e);
    }
    const fn = labels.callEdges.length - tp;
    const fp = rows.length - tp;
    const precision = rows.length === 0 ? 0 : tp / rows.length;
    const recall = labels.callEdges.length === 0 ? 1 : tp / labels.callEdges.length;
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    void labelSet;
    return {
      fixture,
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      precision,
      recall,
      f1,
      missing,
    };
  } finally {
    close();
  }
}
