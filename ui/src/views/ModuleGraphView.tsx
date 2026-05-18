import { useEffect, useMemo, useState } from "react";
import { Background, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { dagreLayout } from "../layout.js";
import { api } from "../api.js";

export function ModuleGraphView(): React.ReactElement {
  const [data, setData] = useState<{
    nodes: { id: number; path: string; language: string | null }[];
    edges: { from_file: number; to_file: number }[];
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .modules()
      .then(setData)
      .catch((e: Error) => setErr(e.message));
  }, []);

  const { nodes, edges } = useMemo(() => {
    if (!data) return { nodes: [] as Node<{ label: string }>[], edges: [] as Edge[] };
    const flowNodes: Node<{ label: string }>[] = data.nodes.map((n) => ({
      id: String(n.id),
      data: { label: n.path.split("/").slice(-2).join("/") },
      position: { x: 0, y: 0 },
      style: { background: "#161b22", color: "#e6edf3", border: "1px solid #30363d", fontSize: 11 },
    }));
    const flowEdges: Edge[] = data.edges.map((e, i) => ({
      id: `${e.from_file}->${e.to_file}-${i}`,
      source: String(e.from_file),
      target: String(e.to_file),
    }));
    return { nodes: dagreLayout(flowNodes, flowEdges), edges: flowEdges };
  }, [data]);

  if (err) return <div style={{ color: "#f85149", padding: 12 }}>{err}</div>;
  if (!data) return <div style={{ color: "#8b949e", padding: 12 }}>loading…</div>;
  return (
    <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
      <Background />
      <Controls />
    </ReactFlow>
  );
}
