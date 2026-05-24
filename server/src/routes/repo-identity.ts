import type { FastifyInstance } from "fastify";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, basename } from "node:path";
import type { ServerContext } from "../types.js";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface RepoIdentity {
  name: string;
  description: string | null;
  language: string | null;
  readme: string | null;
  packageDescription: string | null;
  sources: string[];
  fileCount: number;
  symbolCount: number;
  generatedAt: number;
  cached?: boolean;
}

export function registerRepoIdentityRoutes(app: FastifyInstance, ctx: ServerContext): void {
  app.get<{ Querystring: { refresh?: string } }>("/repo-identity", async (req) => {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const cachePath = resolve(ctx.repoPath, ".dora", "repo-identity.json");

    if (!refresh && existsSync(cachePath)) {
      const age = Date.now() - statSync(cachePath).mtimeMs;
      if (age < MAX_AGE_MS) {
        const cached = JSON.parse(readFileSync(cachePath, "utf8")) as RepoIdentity;
        cached.cached = true;
        return cached;
      }
    }

    const identity = buildIdentity(ctx);
    try {
      const { writeFileSync, mkdirSync } = await import("node:fs");
      mkdirSync(resolve(ctx.repoPath, ".dora"), { recursive: true });
      writeFileSync(cachePath, JSON.stringify(identity, null, 2));
    } catch {
      // cache write best-effort
    }
    return identity;
  });
}

function buildIdentity(ctx: ServerContext): RepoIdentity {
  const root = ctx.repoPath;
  const sources: string[] = [];

  const langRow = ctx.db
    .prepare(`SELECT language, COUNT(*) AS n FROM files GROUP BY language ORDER BY n DESC LIMIT 1`)
    .get() as { language: string; n: number } | undefined;
  const language = langRow?.language ?? null;

  const counts = ctx.db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM files) AS f, (SELECT COUNT(*) FROM symbols) AS s`,
    )
    .get() as { f: number; s: number };

  let name = basename(root);
  let packageDescription: string | null = null;

  const pkgJsonPath = resolve(root, "package.json");
  if (existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as {
        name?: string;
        description?: string;
      };
      if (pkg.name) name = pkg.name.replace(/^@[^/]+\//, "");
      if (pkg.description) packageDescription = pkg.description.trim();
      sources.push("package.json");
    } catch {
      // ignore parse error
    }
  }

  const goModPath = resolve(root, "go.mod");
  if (existsSync(goModPath)) {
    try {
      const txt = readFileSync(goModPath, "utf8");
      const m = txt.match(/^module\s+(\S+)/m);
      if (m?.[1] && name === basename(root)) {
        const mod = m[1];
        const segs = mod.split("/").filter((s) => !/^v\d+$/.test(s));
        name = segs.pop() ?? mod;
      }
      sources.push("go.mod");
    } catch {
      // ignore
    }
  }

  const pyPath = resolve(root, "pyproject.toml");
  if (!packageDescription && existsSync(pyPath)) {
    try {
      const txt = readFileSync(pyPath, "utf8");
      const nm = txt.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
      const desc = txt.match(/^\s*description\s*=\s*["']([^"']+)["']/m);
      if (nm?.[1] && name === basename(root)) name = nm[1];
      if (desc?.[1]) packageDescription = desc[1].trim();
      sources.push("pyproject.toml");
    } catch {
      // ignore
    }
  }

  const cargoPath = resolve(root, "Cargo.toml");
  if (!packageDescription && existsSync(cargoPath)) {
    try {
      const txt = readFileSync(cargoPath, "utf8");
      const nm = txt.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
      const desc = txt.match(/^\s*description\s*=\s*["']([^"']+)["']/m);
      if (nm?.[1] && name === basename(root)) name = nm[1];
      if (desc?.[1]) packageDescription = desc[1].trim();
      sources.push("Cargo.toml");
    } catch {
      // ignore
    }
  }

  const readme = extractReadmeFirstParagraph(root);
  if (readme) sources.push("README");

  const description = packageDescription ?? readme ?? null;

  return {
    name,
    description,
    language,
    readme,
    packageDescription,
    sources,
    fileCount: counts.f,
    symbolCount: counts.s,
    generatedAt: Date.now(),
  };
}

function extractReadmeFirstParagraph(root: string): string | null {
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch {
    return null;
  }
  const candidate = entries.find((e) => /^readme(\.md|\.rst|\.txt)?$/i.test(e));
  if (!candidate) return null;
  let txt: string;
  try {
    txt = readFileSync(resolve(root, candidate), "utf8");
  } catch {
    return null;
  }
  const lines = txt.split(/\r?\n/);
  const paragraphs: string[] = [];
  let buf: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (buf.length) {
        paragraphs.push(buf.join(" "));
        buf = [];
      }
      continue;
    }
    if (/^#+\s/.test(line)) continue;                  // markdown headings
    if (/^=+$/.test(line) || /^-+$/.test(line)) continue; // setext underlines
    if (/^!\[/.test(line)) continue;                    // badge images
    if (/^\[!\[/.test(line)) continue;                  // linked badges
    if (/^<.*>$/.test(line) && !/[a-z]{4,}/.test(line)) continue; // bare html
    buf.push(line);
  }
  if (buf.length) paragraphs.push(buf.join(" "));
  for (const p of paragraphs) {
    if (p.length >= 40) return p.length > 600 ? p.slice(0, 600) + "…" : p;
  }
  return paragraphs[0] ?? null;
}
