import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openCodeIndex } from "@dora/core";
import { ingestRepo, type IngestReport } from "@dora/cli/dist/ingest/index.js";

export interface IndexedFixture {
  readonly fixturePath: string;
  readonly indexPath: string;
  readonly report: IngestReport;
  readonly close: () => void;
  readonly db: ReturnType<typeof openCodeIndex>["db"];
}

export async function indexFixture(name: string): Promise<IndexedFixture> {
  const fixturePath = resolve(import.meta.dirname, "../../test-fixtures", name);
  const dir = mkdtempSync(join(tmpdir(), `dora-bench-${name}-`));
  const indexPath = join(dir, "index.db");
  const idx = openCodeIndex({ path: indexPath });
  const report = await ingestRepo({ root: fixturePath, db: idx.db });
  return {
    fixturePath,
    indexPath,
    report,
    db: idx.db,
    close: () => idx.close(),
  };
}
