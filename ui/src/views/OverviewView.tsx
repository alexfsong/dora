import { useEffect, useState } from "react";
import { api, type MacroResponse, type MacroSubsystem, type RepoIdentity } from "../api.js";

export interface OverviewViewProps {
  readonly onPick: (symbolId: number) => void;
}

export function OverviewView({ onPick }: OverviewViewProps): React.ReactElement {
  const [macro, setMacro] = useState<MacroResponse | null>(null);
  const [macroErr, setMacroErr] = useState<string | null>(null);
  const [macroLoading, setMacroLoading] = useState(false);
  const [identity, setIdentity] = useState<RepoIdentity | null>(null);

  useEffect(() => {
    setMacroLoading(true);
    api
      .macro()
      .then((m) => {
        setMacro(m);
        setMacroErr(null);
      })
      .catch((e: Error) => setMacroErr(e.message))
      .finally(() => setMacroLoading(false));
    api
      .repoIdentity()
      .then(setIdentity)
      .catch(() => undefined);
  }, []);

  function refreshMacro(): void {
    setMacroLoading(true);
    setMacroErr(null);
    api
      .macro(true)
      .then((m) => setMacro(m))
      .catch((e: Error) => setMacroErr(e.message))
      .finally(() => setMacroLoading(false));
  }

  return (
    <div style={{ overflow: "auto", height: "100%", padding: "12px 18px" }}>
      <RepoHeader identity={identity} />
      <MacroSection
        macro={macro}
        loading={macroLoading}
        err={macroErr}
        onPickSymbol={onPick}
        onRefresh={refreshMacro}
      />
    </div>
  );
}

function RepoHeader({ identity }: { identity: RepoIdentity | null }): React.ReactElement {
  if (!identity) {
    return (
      <div style={{ marginBottom: 14, color: "#6e7681", fontSize: 12 }}>loading repo identity…</div>
    );
  }
  return (
    <header style={{ marginBottom: 16, paddingBottom: 12, borderBottom: "1px solid #21262d" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 20, color: "#c9d1d9" }}>{identity.name}</h2>
        {identity.language && (
          <span
            style={{
              background: "#21262d",
              color: "#8b949e",
              padding: "1px 7px",
              borderRadius: 3,
              fontSize: 10,
              textTransform: "uppercase",
              letterSpacing: 0.4,
            }}
          >
            {identity.language}
          </span>
        )}
        <span style={{ color: "#6e7681", fontSize: 11 }}>
          {identity.fileCount} files · {identity.symbolCount} symbols
        </span>
        {identity.sources.length > 0 && (
          <span style={{ color: "#484f58", fontSize: 10, marginLeft: "auto" }}>
            sources: {identity.sources.join(", ")}
          </span>
        )}
      </div>
      {identity.description && (
        <p style={{ margin: "6px 0 0", fontSize: 13, color: "#c9d1d9", lineHeight: 1.45 }}>
          {identity.description}
        </p>
      )}
      {!identity.description && identity.readme && (
        <p style={{ margin: "6px 0 0", fontSize: 13, color: "#c9d1d9", lineHeight: 1.45 }}>
          {identity.readme}
        </p>
      )}
    </header>
  );
}

const miniBtn: React.CSSProperties = {
  background: "transparent",
  color: "#79c0ff",
  border: "1px solid #30363d",
  borderRadius: 3,
  padding: "1px 6px",
  fontSize: 11,
  cursor: "pointer",
};

const ROLE_COLORS: Record<string, { bg: string; fg: string }> = {
  plumbing: { bg: "#1f3a52", fg: "#79c0ff" },
  "command-surface": { bg: "#3a2e1f", fg: "#f0b429" },
  adapter: { bg: "#2f1f3a", fg: "#d2a8ff" },
  feature: { bg: "#1f3a2e", fg: "#7ee787" },
  data: { bg: "#3a1f2e", fg: "#ffa198" },
  "long-tail-fallback": { bg: "#21262d", fg: "#8b949e" },
};

function MacroSection({
  macro,
  loading,
  err,
  onPickSymbol,
  onRefresh,
}: {
  macro: MacroResponse | null;
  loading: boolean;
  err: string | null;
  onPickSymbol: (id: number) => void;
  onRefresh: () => void;
}): React.ReactElement {
  const [expanded, setExpanded] = useState<string | null>(null);

  if (loading && !macro) {
    return (
      <div style={{ padding: 10, color: "#8b949e", fontSize: 12, marginBottom: 14 }}>
        loading macro overview… (first run may take ~30s)
      </div>
    );
  }
  if (err && !macro) {
    return (
      <div style={{ padding: 10, color: "#f85149", fontSize: 12, marginBottom: 14 }}>
        macro: {err}
      </div>
    );
  }
  if (!macro) return <></>;

  const grouped = new Map<string, MacroSubsystem[]>();
  for (const s of macro.subsystems) {
    if (!grouped.has(s.role)) grouped.set(s.role, []);
    grouped.get(s.role)!.push(s);
  }
  const roleOrder = [
    "command-surface",
    "feature",
    "adapter",
    "plumbing",
    "data",
    "long-tail-fallback",
  ];
  for (const r of roleOrder) {
    const arr = grouped.get(r);
    if (arr) arr.sort((a, b) => b.members.length - a.members.length);
  }
  const readingOrder: MacroSubsystem[] = [];
  for (const r of roleOrder) {
    const arr = grouped.get(r);
    if (arr) readingOrder.push(...arr);
  }
  const startHere = readingOrder[0] ?? null;
  const readingNumber = new Map<string, number>();
  readingOrder.forEach((s, i) => readingNumber.set(s.name, i + 1));

  return (
    <section
      style={{
        marginBottom: 18,
        border: "1px solid #21262d",
        borderRadius: 6,
        padding: 12,
        background: "#0d1117",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 8,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 15 }}>Macro subsystems ({macro.subsystems.length})</h3>
        <div style={{ color: "#8b949e", fontSize: 11 }}>
          {macro.totals.symbols} symbols · {macro.totals.hallucinated}/{macro.totals.proposed} hallu
          · {macro.cached ? "cached" : "fresh"} ·{" "}
          <button onClick={onRefresh} style={miniBtn} disabled={loading}>
            {loading ? "refreshing…" : "refresh"}
          </button>
        </div>
      </div>

      {startHere && (
        <div
          style={{
            marginBottom: 10,
            padding: "8px 10px",
            background: "#161b22",
            border: "1px solid #21262d",
            borderLeft: `3px solid ${(ROLE_COLORS[startHere.role] ?? { fg: "#79c0ff" }).fg}`,
            borderRadius: 4,
            fontSize: 12,
          }}
        >
          <strong style={{ color: "#c9d1d9" }}>Start here →</strong>{" "}
          <code style={{ color: "#79c0ff" }}>{startHere.name}</code>
          {startHere.purpose && <span style={{ color: "#8b949e" }}> · {startHere.purpose}</span>}
          <div style={{ color: "#6e7681", fontSize: 11, marginTop: 2 }}>
            Reading order below: command-surface → feature → adapter → plumbing → data.
          </div>
        </div>
      )}

      {roleOrder.map((role) => {
        const subs = grouped.get(role);
        if (!subs?.length) return null;
        const color = ROLE_COLORS[role] ?? { bg: "#21262d", fg: "#8b949e" };
        return (
          <div key={role} style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span
                style={{
                  background: color.bg,
                  color: color.fg,
                  padding: "1px 8px",
                  borderRadius: 3,
                  fontSize: 10,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                {role}
              </span>
              <span style={{ color: "#6e7681", fontSize: 11 }}>{subs.length}</span>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                gap: 8,
              }}
            >
              {subs.map((s) => (
                <MacroCard
                  key={s.name}
                  sub={s}
                  expanded={expanded === s.name}
                  onToggle={() => setExpanded(expanded === s.name ? null : s.name)}
                  onPickSymbol={onPickSymbol}
                  readingNumber={readingNumber.get(s.name) ?? null}
                />
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function MacroCard({
  sub,
  expanded,
  onToggle,
  onPickSymbol,
  readingNumber,
}: {
  sub: MacroSubsystem;
  expanded: boolean;
  onToggle: () => void;
  onPickSymbol: (id: number) => void;
  readingNumber: number | null;
}): React.ReactElement {
  const sourceBadge = sub.source === "llm" ? "" : sub.source === "folder-fallback" ? " (dir)" : "";
  return (
    <div
      style={{
        background: "#161b22",
        border: "1px solid #21262d",
        borderRadius: 6,
        padding: 8,
        fontSize: 12,
        cursor: "pointer",
      }}
      onClick={onToggle}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <strong style={{ color: "#c9d1d9", fontSize: 13 }}>
          {readingNumber != null && (
            <span
              style={{
                color: "#6e7681",
                fontSize: 11,
                marginRight: 6,
                fontFamily: "monospace",
              }}
            >
              #{readingNumber}
            </span>
          )}
          {sub.name}
          {sourceBadge}
        </strong>
        <span style={{ color: "#6e7681", fontSize: 11 }}>{sub.members.length}</span>
      </div>
      {sub.topicProfile.length > 0 && (
        <div style={{ color: "#8b949e", fontSize: 11, marginTop: 2 }}>
          tags: {sub.topicProfile.join(" · ")}
        </div>
      )}
      {sub.purpose && (
        <div style={{ color: "#8b949e", fontSize: 11, marginTop: 4, lineHeight: 1.4 }}>
          {sub.purpose}
        </div>
      )}
      {expanded && (
        <div style={{ marginTop: 6, borderTop: "1px solid #21262d", paddingTop: 6 }}>
          {sub.rationale && (
            <div style={{ color: "#6e7681", fontSize: 11, fontStyle: "italic", marginBottom: 6 }}>
              {sub.rationale}
            </div>
          )}
          <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {sub.members.slice(0, 8).map((m) => (
              <li key={m.id} style={{ marginBottom: 2 }}>
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    onPickSymbol(m.id);
                  }}
                  style={{
                    color: "#79c0ff",
                    cursor: "pointer",
                    fontFamily: "monospace",
                    fontSize: 11,
                  }}
                >
                  {m.name}
                </span>
                <span style={{ color: "#6e7681", fontSize: 10, marginLeft: 4 }}>
                  {m.filePath.split("/").slice(-2).join("/")}
                </span>
              </li>
            ))}
            {sub.members.length > 8 && (
              <li style={{ color: "#6e7681", fontSize: 10, fontStyle: "italic" }}>
                +{sub.members.length - 8} more
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
