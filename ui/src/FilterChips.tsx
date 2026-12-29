import { useEffect, useMemo, useState } from "react";
import { api, type GraphNode, type MacroResponse } from "./api.js";
import { roleColor } from "./roleColors.js";

export interface ImplFilters {
  subsystems: string[];
  roles: string[];
  dirs: string[];
  kinds: string[];
}

export interface FilterChipsProps {
  readonly nodes: GraphNode[];
  readonly value: ImplFilters;
  readonly onChange: (next: ImplFilters) => void;
}

interface SymbolMeta {
  subsystem: string | null;
  role: string | null;
}

export function useNodeMeta(nodes: GraphNode[]): {
  metaById: Map<number, SymbolMeta>;
  subsystems: string[];
  roles: string[];
  dirs: string[];
  kinds: string[];
} {
  const [macro, setMacro] = useState<MacroResponse | null>(null);
  useEffect(() => {
    api
      .macro()
      .then(setMacro)
      .catch(() => undefined);
  }, []);

  return useMemo(() => {
    const metaById = new Map<number, SymbolMeta>();
    if (macro) {
      for (const sub of macro.subsystems) {
        for (const id of sub.memberIds) {
          metaById.set(id, { subsystem: sub.name, role: sub.role });
        }
      }
    }
    const subSet = new Set<string>();
    const roleSet = new Set<string>();
    const dirSet = new Set<string>();
    const kindSet = new Set<string>();
    for (const n of nodes) {
      const m = metaById.get(n.symbolId);
      if (m?.subsystem) subSet.add(m.subsystem);
      if (m?.role) roleSet.add(m.role);
      const dir = n.span?.filePath.split("/").filter(Boolean)[0] ?? null;
      if (dir) dirSet.add(dir);
      if (n.kind) kindSet.add(n.kind);
    }
    return {
      metaById,
      subsystems: Array.from(subSet).sort(),
      roles: Array.from(roleSet).sort(),
      dirs: Array.from(dirSet).sort(),
      kinds: Array.from(kindSet).sort(),
    };
  }, [macro, nodes]);
}

export function applyFilters(
  nodes: GraphNode[],
  filters: ImplFilters,
  metaById: Map<number, SymbolMeta>
): GraphNode[] {
  const any =
    filters.subsystems.length === 0 &&
    filters.roles.length === 0 &&
    filters.dirs.length === 0 &&
    filters.kinds.length === 0;
  if (any) return nodes;
  return nodes.filter((n) => {
    const m = metaById.get(n.symbolId);
    if (filters.subsystems.length && !(m?.subsystem && filters.subsystems.includes(m.subsystem)))
      return false;
    if (filters.roles.length && !(m?.role && filters.roles.includes(m.role))) return false;
    if (filters.dirs.length) {
      const dir = n.span?.filePath.split("/").filter(Boolean)[0] ?? null;
      if (!dir || !filters.dirs.includes(dir)) return false;
    }
    if (filters.kinds.length && !(n.kind && filters.kinds.includes(n.kind))) return false;
    return true;
  });
}

export function FilterChips({ nodes, value, onChange }: FilterChipsProps): React.ReactElement {
  const { subsystems, roles, dirs, kinds } = useNodeMeta(nodes);

  const toggle = (key: keyof ImplFilters, item: string) => {
    const cur = value[key];
    const next = cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item];
    onChange({ ...value, [key]: next });
  };

  const total =
    value.subsystems.length + value.roles.length + value.dirs.length + value.kinds.length;

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 4,
        padding: "6px 8px",
        borderBottom: "1px solid #21262d",
        fontSize: 11,
        alignItems: "center",
      }}
    >
      <Group
        label="role"
        items={roles}
        value={value.roles}
        onToggle={(i) => toggle("roles", i)}
        color={(r) => roleColor(r).fg}
      />
      <Group
        label="sub"
        items={subsystems}
        value={value.subsystems}
        onToggle={(i) => toggle("subsystems", i)}
      />
      <Group label="dir" items={dirs} value={value.dirs} onToggle={(i) => toggle("dirs", i)} />
      <Group label="kind" items={kinds} value={value.kinds} onToggle={(i) => toggle("kinds", i)} />
      {total > 0 && (
        <button
          onClick={() => onChange({ subsystems: [], roles: [], dirs: [], kinds: [] })}
          style={{
            background: "transparent",
            border: "1px solid #30363d",
            borderRadius: 4,
            color: "#8b949e",
            padding: "1px 6px",
            cursor: "pointer",
            fontSize: 11,
            marginLeft: 6,
          }}
        >
          clear ({total})
        </button>
      )}
    </div>
  );
}

function Group(props: {
  label: string;
  items: string[];
  value: string[];
  onToggle: (item: string) => void;
  color?: (item: string) => string;
}): React.ReactElement {
  const { label, items, value, onToggle, color } = props;
  if (items.length === 0) return <></>;
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 3, alignItems: "center" }}>
      <span style={{ color: "#6e7681", marginRight: 2 }}>{label}:</span>
      {items.map((item) => {
        const active = value.includes(item);
        const fg = color ? color(item) : "#79c0ff";
        return (
          <button
            key={item}
            onClick={() => onToggle(item)}
            style={{
              background: active ? fg : "transparent",
              border: `1px solid ${fg}`,
              borderRadius: 10,
              color: active ? "#0d1117" : fg,
              padding: "1px 6px",
              cursor: "pointer",
              fontSize: 11,
            }}
          >
            {item}
          </button>
        );
      })}
    </span>
  );
}
