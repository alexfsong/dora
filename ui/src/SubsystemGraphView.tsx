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
import dagre from "@dagrejs/dagre";
import { api, type SubsystemGraphResponse, type SubsystemGraphNode } from "./api.js";
import { roleColor } from "./roleColors.js";
import { DirectoryGraphView } from "./DirectoryGraphView.js";

export interface SubsystemGraphViewProps {
  readonly onSelectSubsystem: (sub: SubsystemGraphNode) => void;
  readonly onDrillSubsystem?: (sub: SubsystemGraphNode) => void;
  readonly selectedSubsystemName: string | null;
}

type Data = {
  label: string;
  role: string;
  members: number;
  purpose: string;
  selected: boolean;
};

function sizeFor(members: number, maxMembers: number): { w: number; h: number } {
  const scale = Math.min(1, members / Math.max(maxMembers, 1));
  const w = 160 + Math.round(scale * 140);
  const h = 60 + Math.round(scale * 40);
  return { w, h };
}

function layout(nodes: Node<Data>[], edges: Edge[], maxMembers: number): Node<Data>[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 40, ranksep: 90 });
  for (const n of nodes) {
    const { w, h } = sizeFor(n.data.members, maxMembers);
    g.setNode(n.id, { width: w, height: h });
  }
  for (const e of edges) g.setEdge(e.source, e.target);
  dagre.layout(g);
  return nodes.map((n) => {
    const pos = g.node(n.id);
    const { w, h } = sizeFor(n.data.members, maxMembers);
    return {
      ...n,
      position: { x: pos.x - w / 2, y: pos.y - h / 2 },
      width: w,
      height: h,
      style: { width: w, height: h },
    };
  });
}

export function SubsystemGraphView(props: SubsystemGraphViewProps): React.ReactElement {
  return (
    <ReactFlowProvider>
      <SubsystemGraphInner {...props} />
    </ReactFlowProvider>
  );
}

function SubsystemGraphInner({
  onSelectSubsystem,
  onDrillSubsystem,
  selectedSubsystemName,
}: SubsystemGraphViewProps): React.ReactElement {
  const [data, setData] = useState<SubsystemGraphResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const flow = useReactFlow();

  useEffect(() => {
    api
      .subsystemGraph()
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, []);

  const subByName = useMemo(() => {
    const m = new Map<string, SubsystemGraphNode>();
    for (const n of data?.nodes ?? []) m.set(n.id, n);
    return m;
  }, [data]);

  const maxMembers = useMemo(
    () => Math.max(1, ...(data?.nodes ?? []).map((n) => n.memberCount)),
    [data]
  );

  const { nodes, edges } = useMemo(() => {
    if (!data) return { nodes: [] as Node<Data>[], edges: [] as Edge[] };
    const rawNodes: Node<Data>[] = data.nodes.map((n) => {
      const c = roleColor(n.role);
      return {
        id: n.id,
        position: { x: 0, y: 0 },
        type: "default",
        data: {
          label: n.name,
          role: n.role,
          members: n.memberCount,
          purpose: n.purpose,
          selected: selectedSubsystemName === n.id,
        },
        style: {
          background: selectedSubsystemName === n.id ? c.bg : "#161b22",
          border: `2px solid ${c.fg}`,
          color: "#e6edf3",
          fontSize: 12,
        },
      };
    });
    const maxW = Math.max(1, ...data.edges.map((e) => e.weight));
    const rawEdges: Edge[] = data.edges.map((e) => ({
      id: `${e.from}->${e.to}`,
      source: e.from,
      target: e.to,
      label: String(e.weight),
      style: { strokeWidth: 1 + Math.round((e.weight / maxW) * 4) },
    }));
    return { nodes: layout(rawNodes, rawEdges, maxMembers), edges: rawEdges };
  }, [data, selectedSubsystemName, maxMembers]);

  const styled = useMemo(
    () =>
      nodes.map((n) => ({
        ...n,
        data: { ...n.data, label: `${n.data.label}\n${n.data.members} members · ${n.data.role}` },
        style: { ...n.style, whiteSpace: "pre" as const, textAlign: "center" as const },
      })),
    [nodes]
  );

  useEffect(() => {
    if (!selectedSubsystemName) return;
    const t = nodes.find((n) => n.id === selectedSubsystemName);
    if (!t) return;
    const w = (t.width ?? 200) / 2;
    const h = (t.height ?? 60) / 2;
    flow.setCenter(t.position.x + w, t.position.y + h, {
      duration: 350,
      zoom: flow.getZoom(),
    });
  }, [selectedSubsystemName, nodes, flow]);

  const handleClick: NodeMouseHandler = (_, n) => {
    const sub = subByName.get(n.id);
    if (sub) onSelectSubsystem(sub);
  };

  const handleDouble: NodeMouseHandler = (_, n) => {
    const sub = subByName.get(n.id);
    if (sub && onDrillSubsystem) onDrillSubsystem(sub);
  };

  if (err) return <div style={{ padding: 12, color: "#f85149" }}>graph: {err}</div>;
  if (!data) return <div style={{ padding: 12, color: "#8b949e" }}>loading…</div>;
  if (!data.available) return <DirectoryGraphView />;

  return (
    <ReactFlow
      nodes={styled}
      edges={edges}
      onNodeClick={handleClick}
      onNodeDoubleClick={handleDouble}
      fitView
      proOptions={{ hideAttribution: true }}
    >
      <Background />
      <Controls />
    </ReactFlow>
  );
}
