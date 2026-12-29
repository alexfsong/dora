import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { api, type SubsystemDrillResponse } from "./api.js";
import { dagreLayout } from "./layout.js";
import { roleColor } from "./roleColors.js";

export interface SubsystemDrillViewProps {
  readonly subsystemName: string;
  readonly selectedSymbolId: number | null;
  readonly onPickMember: (symbolId: number) => void;
  readonly onPickGhost: (subsystemName: string) => void;
}

type NodeData = {
  label: string;
  sub: string;
  selected: boolean;
  kind: "member" | "ghost";
};

export function SubsystemDrillView(props: SubsystemDrillViewProps): React.ReactElement {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}

function Inner({
  subsystemName,
  selectedSymbolId,
  onPickMember,
  onPickGhost,
}: SubsystemDrillViewProps): React.ReactElement {
  const [data, setData] = useState<SubsystemDrillResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const flow = useReactFlow();

  useEffect(() => {
    setData(null);
    setErr(null);
    api
      .subsystemDrill(subsystemName)
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, [subsystemName]);

  const { nodes, edges } = useMemo(() => {
    if (!data) return { nodes: [] as Node<NodeData>[], edges: [] as Edge[] };
    const memberNodes: Node<NodeData>[] = data.members.map((m) => ({
      id: String(m.symbolId),
      position: { x: 0, y: 0 },
      type: "default",
      data: {
        label: m.name,
        sub: `${m.filePath.split("/").pop()}\n${m.kind}`,
        selected: selectedSymbolId === m.symbolId,
        kind: "member",
      },
    }));
    const ghostNodes: Node<NodeData>[] = data.ghosts.map((g) => ({
      id: `ghost:${g.subsystem}:${g.direction}`,
      position: { x: 0, y: 0 },
      type: "default",
      data: {
        label: `${g.direction === "in" ? "← " : "→ "}${g.subsystem}`,
        sub: `${g.edges} ${g.direction === "in" ? "incoming" : "outgoing"}`,
        selected: false,
        kind: "ghost",
      },
    }));

    const intra: Edge[] = data.intraEdges.map((e) => ({
      id: `${e.from}->${e.to}:${e.kind}`,
      source: String(e.from),
      target: String(e.to),
      label: e.count > 1 ? String(e.count) : undefined,
      style: { strokeWidth: 1 + Math.min(3, e.count - 1) },
    }));

    // Connect ghosts to one representative member each (highest-PR) for layout coherence.
    const topMember =
      data.members.length > 0 ? data.members.reduce((a, b) => (a.pr > b.pr ? a : b)) : null;
    const ghostEdges: Edge[] = topMember
      ? data.ghosts.map((g) => ({
          id: `ghost-edge:${g.subsystem}:${g.direction}`,
          source: g.direction === "in" ? `ghost:${g.subsystem}:in` : String(topMember.symbolId),
          target: g.direction === "in" ? String(topMember.symbolId) : `ghost:${g.subsystem}:out`,
          style: { stroke: "#484f58", strokeDasharray: "3 3" },
          animated: false,
        }))
      : [];

    const allNodes = [...memberNodes, ...ghostNodes];
    const allEdges = [...intra, ...ghostEdges];
    return { nodes: dagreLayout(allNodes, allEdges), edges: allEdges };
  }, [data, selectedSymbolId]);

  const ghostColor = (subsystemName: string): { bg: string; fg: string } => {
    const g = data?.ghosts.find((gh) => gh.subsystem === subsystemName);
    return roleColor(g?.role);
  };

  const styled = useMemo(
    () =>
      nodes.map((n) => {
        if (n.data.kind === "ghost") {
          const subName = n.id.split(":")[1] ?? "";
          const c = ghostColor(subName);
          return {
            ...n,
            data: { ...n.data, label: `${n.data.label}\n${n.data.sub}` },
            style: {
              background: "#0d1117",
              border: `1px dashed ${c.fg}`,
              color: c.fg,
              fontSize: 11,
              whiteSpace: "pre" as const,
              textAlign: "center" as const,
              fontStyle: "italic" as const,
              opacity: 0.85,
            },
          };
        }
        return {
          ...n,
          data: { ...n.data, label: `${n.data.label}\n${n.data.sub ?? ""}` },
          style: {
            background: n.data.selected ? "#1f3a52" : "#161b22",
            border: n.data.selected ? "1px solid #58a6ff" : "1px solid #30363d",
            color: "#e6edf3",
            fontSize: 12,
            whiteSpace: "pre" as const,
          },
        };
      }),
    [nodes, data]
  );

  useEffect(() => {
    if (selectedSymbolId == null) return;
    const t = nodes.find(
      (n) => n.data.kind === "member" && Number.parseInt(n.id, 10) === selectedSymbolId
    );
    if (!t) return;
    const w = (t.width ?? 200) / 2;
    const h = (t.height ?? 60) / 2;
    flow.setCenter(t.position.x + w, t.position.y + h, { duration: 350, zoom: flow.getZoom() });
  }, [selectedSymbolId, nodes, flow]);

  const handleClick: NodeMouseHandler = (_, n) => {
    if ((n.data as NodeData).kind === "ghost") {
      const parts = n.id.split(":");
      const subName = parts[1];
      if (subName) onPickGhost(subName);
    } else {
      onPickMember(Number.parseInt(n.id, 10));
    }
  };

  if (err) return <div style={{ padding: 12, color: "#f85149" }}>drill: {err}</div>;
  if (!data) return <div style={{ padding: 12, color: "#8b949e" }}>loading…</div>;

  return (
    <ReactFlow
      nodes={styled}
      edges={edges}
      onNodeClick={handleClick}
      fitView
      proOptions={{ hideAttribution: true }}
    >
      <Background />
      <Controls />
    </ReactFlow>
  );
}
