import { useEffect, useMemo, useState } from "react";
import {
  api,
  type OverviewResponse,
  type OverviewSubsystem,
  type OverviewSymbol,
  type OverviewHotPath,
  type MacroResponse,
  type MacroSubsystem,
} from "../api.js";

export interface OverviewViewProps {
  readonly onPick: (symbolId: number) => void;
}

export function OverviewView({ onPick }: OverviewViewProps): React.ReactElement {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [activeSubsystem, setActiveSubsystem] = useState<number | null>(null);
  const [macro, setMacro] = useState<MacroResponse | null>(null);
  const [macroErr, setMacroErr] = useState<string | null>(null);
  const [macroLoading, setMacroLoading] = useState(false);

  useEffect(() => {
    api
      .overview()
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, []);

  useEffect(() => {
    setMacroLoading(true);
    api
      .macro()
      .then((m) => { setMacro(m); setMacroErr(null); })
      .catch((e: Error) => setMacroErr(e.message))
      .finally(() => setMacroLoading(false));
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

  const apiFiltered = useMemo(() => {
    if (!data) return [];
    const f = filter.trim().toLowerCase();
    return data.apiSurface.filter((s) => {
      if (activeSubsystem != null && s.community !== activeSubsystem) return false;
      if (!f) return true;
      return (
        s.name.toLowerCase().includes(f) ||
        s.fqName.toLowerCase().includes(f) ||
        s.filePath.toLowerCase().includes(f)
      );
    });
  }, [data, filter, activeSubsystem]);

  if (err) return <div style={{ color: "#f85149", padding: 16 }}>{err}</div>;
  if (!data) return <div style={{ padding: 16, color: "#8b949e" }}>loading overview…</div>;

  return (
    <div style={{ overflow: "auto", height: "100%", padding: "12px 18px" }}>
      <header style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Where to start</h2>
        <div style={{ color: "#8b949e", fontSize: 12, marginTop: 4 }}>
          {data.filtered.kept} relevant symbols ({data.filtered.excluded} excluded as tests/examples) ·{" "}
          {data.subsystems.length} subsystems · {data.apiSurface.length} API entries
        </div>
      </header>

      <MacroSection
        macro={macro}
        loading={macroLoading}
        err={macroErr}
        onPickSymbol={onPick}
        onRefresh={refreshMacro}
      />

      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: 24 }}>
        {/* LEFT: subsystems + tour */}
        <div>
          <Section title="Take the tour">
            <div style={{ color: "#8b949e", fontSize: 12, marginBottom: 6 }}>
              Top API symbol from each major subsystem, in importance order. Click to walk.
            </div>
            <ol style={{ paddingLeft: 22, margin: 0 }}>
              {data.tour.map((s, i) => (
                <li key={s.id} style={{ marginBottom: 4 }}>
                  <SymbolLink sym={s} onPick={onPick} />
                  <span style={{ color: "#6e7681", marginLeft: 6, fontSize: 11 }}>step {i + 1}</span>
                </li>
              ))}
            </ol>
          </Section>

          <Section title={`Subsystems (${data.subsystems.length})`}>
            <div style={{ color: "#8b949e", fontSize: 12, marginBottom: 6 }}>
              Click to filter API surface to this cluster. Click again to clear.
            </div>
            <ul className="dora-node-list" style={{ margin: 0 }}>
              {data.subsystems.map((sub) => (
                <SubsystemRow
                  key={sub.id}
                  sub={sub}
                  active={activeSubsystem === sub.id}
                  onClick={() =>
                    setActiveSubsystem((cur) => (cur === sub.id ? null : sub.id))
                  }
                  onPickSymbol={onPick}
                />
              ))}
            </ul>
          </Section>
        </div>

        {/* RIGHT: API surface + hot paths */}
        <div>
          <Section title={`Public API surface (${apiFiltered.length}/${data.apiSurface.length})`}>
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="filter by name, file…"
              style={{
                width: "100%",
                background: "#0d1117",
                color: "#c9d1d9",
                border: "1px solid #30363d",
                borderRadius: 4,
                padding: "4px 8px",
                marginBottom: 6,
                fontSize: 13,
              }}
            />
            {activeSubsystem != null && (
              <div style={{ fontSize: 11, color: "#8b949e", marginBottom: 4 }}>
                filtered to subsystem #{activeSubsystem} —{" "}
                <button
                  style={miniBtn}
                  onClick={() => setActiveSubsystem(null)}
                >
                  clear
                </button>
              </div>
            )}
            <ul className="dora-node-list" style={{ margin: 0, maxHeight: 280, overflow: "auto" }}>
              {apiFiltered.slice(0, 50).map((s) => (
                <li
                  key={s.id}
                  onClick={() => onPick(s.id)}
                  style={{ cursor: "pointer" }}
                  title={`${s.filePath}:${s.startLine}`}
                >
                  <span>
                    <code style={{ color: "#79c0ff" }}>{s.name}</code>
                    <span style={{ color: "#6e7681", fontSize: 11, marginLeft: 6 }}>
                      {s.filePath.split("/").slice(-2).join("/")}
                    </span>
                  </span>
                  <span className="dora-kind">{s.kind}</span>
                </li>
              ))}
            </ul>
          </Section>

          <Section title={`Hot call paths (${data.hotPaths.length})`}>
            <div style={{ color: "#8b949e", fontSize: 12, marginBottom: 6 }}>
              Greedy descent from API symbols. Same-name dedup, cross-dir preferred. Click any step.
            </div>
            <ol style={{ paddingLeft: 22, margin: 0 }}>
              {data.hotPaths.slice(0, 10).map((p, i) => (
                <HotPathRow key={i} path={p} onPick={onPick} />
              ))}
            </ol>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section
      style={{
        background: "#0d1117",
        border: "1px solid #21262d",
        borderRadius: 6,
        padding: 12,
        marginBottom: 16,
      }}
    >
      <h3 style={{ margin: "0 0 8px", fontSize: 13, color: "#c9d1d9", textTransform: "uppercase", letterSpacing: 0.5 }}>
        {title}
      </h3>
      {children}
    </section>
  );
}

function SubsystemRow({
  sub,
  active,
  onClick,
  onPickSymbol,
}: {
  sub: OverviewSubsystem;
  active: boolean;
  onClick: () => void;
  onPickSymbol: (id: number) => void;
}): React.ReactElement {
  return (
    <li
      className={active ? "selected" : ""}
      onClick={onClick}
      style={{ cursor: "pointer", flexDirection: "column", alignItems: "stretch" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span>
          <strong>{sub.dominantDir === "." ? "(repo root)" : sub.dominantDir}</strong>
          <span style={{ color: "#8b949e", fontSize: 11, marginLeft: 8 }}>{sub.size} symbols</span>
        </span>
        <span className="dora-kind">imp {(sub.totalPr * 100).toFixed(1)}</span>
      </div>
      <div style={{ fontSize: 12, color: "#8b949e", marginTop: 2 }}>
        {sub.top.slice(0, 5).map((s, i) => (
          <span key={s.id}>
            {i > 0 && " · "}
            <span
              onClick={(e) => {
                e.stopPropagation();
                onPickSymbol(s.id);
              }}
              style={{ color: "#79c0ff", cursor: "pointer" }}
            >
              {s.name}
            </span>
          </span>
        ))}
      </div>
    </li>
  );
}

function HotPathRow({
  path,
  onPick,
}: {
  path: OverviewHotPath;
  onPick: (id: number) => void;
}): React.ReactElement {
  return (
    <li style={{ marginBottom: 6, fontSize: 13, lineHeight: 1.5 }}>
      {path.chain.map((s, i) => (
        <span key={`${s.id}-${i}`}>
          {i > 0 && <span style={{ color: "#6e7681" }}> → </span>}
          <span
            onClick={() => onPick(s.id)}
            style={{ color: "#79c0ff", cursor: "pointer" }}
            title={`${s.filePath}:${s.startLine}`}
          >
            {s.name}
          </span>
        </span>
      ))}
    </li>
  );
}

function SymbolLink({
  sym,
  onPick,
}: {
  sym: OverviewSymbol;
  onPick: (id: number) => void;
}): React.ReactElement {
  return (
    <span>
      <span
        onClick={() => onPick(sym.id)}
        style={{ color: "#79c0ff", cursor: "pointer", fontFamily: "monospace" }}
      >
        {sym.fqName}
      </span>
      <span style={{ color: "#6e7681", fontSize: 11, marginLeft: 6 }}>
        {sym.filePath}:{sym.startLine}
      </span>
    </span>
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
  const roleOrder = ["command-surface", "feature", "adapter", "plumbing", "data", "long-tail-fallback"];

  return (
    <section style={{ marginBottom: 18, border: "1px solid #21262d", borderRadius: 6, padding: 12, background: "#0d1117" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Macro subsystems ({macro.subsystems.length})</h3>
        <div style={{ color: "#8b949e", fontSize: 11 }}>
          {macro.totals.symbols} symbols · {macro.totals.hallucinated}/{macro.totals.proposed} hallu ·{" "}
          {macro.cached ? "cached" : "fresh"} ·{" "}
          <button onClick={onRefresh} style={miniBtn} disabled={loading}>
            {loading ? "refreshing…" : "refresh"}
          </button>
        </div>
      </div>

      {roleOrder.map((role) => {
        const subs = grouped.get(role);
        if (!subs?.length) return null;
        const color = ROLE_COLORS[role] ?? { bg: "#21262d", fg: "#8b949e" };
        return (
          <div key={role} style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
              <span style={{
                background: color.bg, color: color.fg,
                padding: "1px 8px", borderRadius: 3, fontSize: 10, textTransform: "uppercase", letterSpacing: 0.4,
              }}>{role}</span>
              <span style={{ color: "#6e7681", fontSize: 11 }}>{subs.length}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 8 }}>
              {subs.map((s) => (
                <MacroCard
                  key={s.name}
                  sub={s}
                  expanded={expanded === s.name}
                  onToggle={() => setExpanded(expanded === s.name ? null : s.name)}
                  onPickSymbol={onPickSymbol}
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
}: {
  sub: MacroSubsystem;
  expanded: boolean;
  onToggle: () => void;
  onPickSymbol: (id: number) => void;
}): React.ReactElement {
  const sourceBadge = sub.source === "llm" ? "" : sub.source === "folder-fallback" ? " (dir)" : "";
  return (
    <div style={{
      background: "#161b22",
      border: "1px solid #21262d",
      borderRadius: 6,
      padding: 8,
      fontSize: 12,
      cursor: "pointer",
    }} onClick={onToggle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <strong style={{ color: "#c9d1d9", fontSize: 13 }}>{sub.name}{sourceBadge}</strong>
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
                  onClick={(e) => { e.stopPropagation(); onPickSymbol(m.id); }}
                  style={{ color: "#79c0ff", cursor: "pointer", fontFamily: "monospace", fontSize: 11 }}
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
