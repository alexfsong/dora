import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import { api, type DirectoryGraphResponse } from "./api.js";

type NodeData = { label: string };

function layout(
  nodes: Node<NodeData>[],
  edges: Edge[],
  sizeOf: (id: string) => { w: number; h: number }
): Node<NodeData>[] {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: "LR", nodesep: 32, ranksep: 80 });
  for (const n of nodes) {
    const { w, h } = sizeOf(n.id);
    g.setNode(n.id, { width: w, height: h });
  }
  for (const e of edges) g.setEdge(e.source, e.target);
  dagre.layout(g);
  return nodes.map((n) => {
    const pos = g.node(n.id);
    const { w, h } = sizeOf(n.id);
    return {
      ...n,
      position: { x: pos.x - w / 2, y: pos.y - h / 2 },
      width: w,
      height: h,
      style: { width: w, height: h },
    };
  });
}

export function DirectoryGraphView(): React.ReactElement {
  return (
    <ReactFlowProvider>
      <Inner />
    </ReactFlowProvider>
  );
}

function Inner(): React.ReactElement {
  const [data, setData] = useState<DirectoryGraphResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .directoryGraph()
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, []);

  const { nodes, edges } = useMemo(() => {
    if (!data) return { nodes: [] as Node<NodeData>[], edges: [] as Edge[] };
    const max = Math.max(1, ...data.nodes.map((n) => n.fileCount));
    const sizeOf = (id: string) => {
      const n = data.nodes.find((x) => x.id === id);
      const scale = Math.min(1, (n?.fileCount ?? 1) / max);
      return { w: 150 + Math.round(scale * 100), h: 50 + Math.round(scale * 30) };
    };
    const rawNodes: Node<NodeData>[] = data.nodes.map((n) => ({
      id: n.id,
      position: { x: 0, y: 0 },
      type: "default",
      data: {
        label: `${n.name}\n${n.fileCount} files${n.languages.length ? ` · ${n.languages.join(",")}` : ""}`,
      },
      style: {
        background: "#161b22",
        border: "1px solid #30363d",
        color: "#e6edf3",
        fontSize: 12,
        whiteSpace: "pre" as const,
        textAlign: "center" as const,
      },
    }));
    const maxE = Math.max(1, ...data.edges.map((e) => e.count));
    const rawEdges: Edge[] = data.edges.map((e) => ({
      id: `${e.from}->${e.to}`,
      source: e.from,
      target: e.to,
      label: String(e.count),
      style: { strokeWidth: 1 + Math.round((e.count / maxE) * 4) },
    }));
    return { nodes: layout(rawNodes, rawEdges, sizeOf), edges: rawEdges };
  }, [data]);

  if (err) return <div style={{ padding: 12, color: "#f85149" }}>dirs: {err}</div>;
  if (!data) return <div style={{ padding: 12, color: "#8b949e" }}>loading…</div>;

  return (
    <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
      <Background />
      <Controls />
    </ReactFlow>
  );
}
