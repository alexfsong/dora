import { useEffect, useState } from "react";
import { api, type MacroResponse, type MacroSubsystem } from "./api.js";
import { roleColor } from "./roleColors.js";

export interface SubsystemAsideProps {
  readonly selectedName: string | null;
  readonly onSelectSubsystem: (name: string) => void;
  readonly onPickMember: (symbolId: number) => void;
  readonly onDrillSubsystem?: (name: string) => void;
  readonly focusedSymbolId: number | null;
}

const MAX_VISIBLE_MEMBERS = 20;

export function SubsystemAside(props: SubsystemAsideProps): React.ReactElement {
  const { selectedName, onSelectSubsystem, onPickMember, onDrillSubsystem, focusedSymbolId } =
    props;
  const [macro, setMacro] = useState<MacroResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .macro()
      .then(setMacro)
      .catch((e: Error) => setErr(e.message));
  }, []);

  if (err)
    return (
      <aside className="dora-side" style={{ color: "#f85149" }}>
        {err}
      </aside>
    );
  if (!macro)
    return (
      <aside className="dora-side" style={{ color: "#8b949e" }}>
        loading…
      </aside>
    );

  const ordered = [...macro.subsystems].sort((a, b) => b.memberIds.length - a.memberIds.length);

  return (
    <aside className="dora-side" style={{ padding: 8, overflowY: "auto" }}>
      <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 8 }}>
        {ordered.length} subsystems · click to expand
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {ordered.map((sub) => (
          <SubsystemRow
            key={sub.name}
            sub={sub}
            expanded={selectedName === sub.name}
            focusedSymbolId={focusedSymbolId}
            onClick={() => onSelectSubsystem(sub.name)}
            onPickMember={onPickMember}
            {...(onDrillSubsystem ? { onDrill: () => onDrillSubsystem(sub.name) } : {})}
          />
        ))}
      </ul>
    </aside>
  );
}

function SubsystemRow(props: {
  sub: MacroSubsystem;
  expanded: boolean;
  focusedSymbolId: number | null;
  onClick: () => void;
  onPickMember: (id: number) => void;
  onDrill?: () => void;
}): React.ReactElement {
  const { sub, expanded, focusedSymbolId, onClick, onPickMember, onDrill } = props;
  const c = roleColor(sub.role);
  const members = [...sub.members].sort((a, b) => b.pr - a.pr).slice(0, MAX_VISIBLE_MEMBERS);
  return (
    <li style={{ marginBottom: 6 }}>
      <button
        onClick={onClick}
        style={{
          width: "100%",
          textAlign: "left",
          background: expanded ? c.bg : "transparent",
          border: `1px solid ${c.fg}`,
          borderRadius: 4,
          color: "#e6edf3",
          padding: "4px 6px",
          cursor: "pointer",
          fontSize: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <strong style={{ color: c.fg }}>{sub.name}</strong>
          <span style={{ color: "#8b949e", fontSize: 11 }}>{sub.memberIds.length}</span>
        </div>
        <div style={{ fontSize: 10, color: "#8b949e", marginTop: 2 }}>{sub.role}</div>
      </button>
      {expanded && (
        <ul
          style={{
            listStyle: "none",
            margin: "4px 0 0 0",
            padding: "4px 4px 4px 10px",
            borderLeft: `2px solid ${c.fg}`,
            fontSize: 11,
          }}
        >
          {sub.purpose && (
            <li style={{ color: "#8b949e", fontStyle: "italic", marginBottom: 6 }}>
              {sub.purpose}
            </li>
          )}
          {onDrill && (
            <li style={{ marginBottom: 6 }}>
              <button
                onClick={onDrill}
                style={{
                  background: "transparent",
                  border: `1px solid ${c.fg}`,
                  borderRadius: 4,
                  color: c.fg,
                  padding: "2px 6px",
                  cursor: "pointer",
                  fontSize: 11,
                }}
              >
                drill into graph →
              </button>
            </li>
          )}
          {members.map((m) => {
            const focused = m.id === focusedSymbolId;
            return (
              <li
                key={m.id}
                onClick={() => onPickMember(m.id)}
                style={{
                  cursor: "pointer",
                  padding: "2px 4px",
                  borderRadius: 3,
                  background: focused ? "#1f3a52" : "transparent",
                  color: focused ? "#58a6ff" : "#e6edf3",
                  display: "flex",
                  justifyContent: "space-between",
                }}
                title={`${m.fqName} · ${m.filePath}`}
              >
                <span
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {m.name}
                </span>
                <span style={{ color: "#6e7681", fontSize: 10 }}>{m.kind}</span>
              </li>
            );
          })}
          {sub.members.length > MAX_VISIBLE_MEMBERS && (
            <li style={{ color: "#6e7681", fontSize: 10, marginTop: 4 }}>
              +{sub.members.length - MAX_VISIBLE_MEMBERS} more
            </li>
          )}
        </ul>
      )}
    </li>
  );
}
