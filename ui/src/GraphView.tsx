import { useEffect, useMemo } from "react";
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
import { dagreLayout } from "./layout.js";
import type { GraphNode, WalkthroughStep } from "./api.js";

export interface GraphViewProps {
  readonly nodes: GraphNode[];
  readonly steps: WalkthroughStep[];
  readonly selectedSymbolId: number | null;
  readonly onPick: (symbolId: number) => void;
  readonly onZoom: (step: WalkthroughStep) => void;
}

type Data = { label: string; sub: string; selected: boolean };

function buildNodes(
  graph: GraphNode[],
  steps: WalkthroughStep[],
  selected: number | null
): Node<Data>[] {
  const fromSteps = new Map<number, { label: string; sub: string }>();
  for (const s of steps) {
    fromSteps.set(s.symbolId, {
      label: `#${s.symbolId}`,
      sub: `${s.span.filePath.split("/").pop() ?? s.span.filePath}:${s.span.startLine}`,
    });
  }
  const result: Node<Data>[] = [];
  const seen = new Set<number>();
  for (const n of graph) {
    seen.add(n.symbolId);
    result.push({
      id: String(n.symbolId),
      data: {
        label: n.name ?? `#${n.symbolId}`,
        sub: n.kind ?? "",
        selected: selected === n.symbolId,
      },
      position: { x: 0, y: 0 },
      type: "default",
    });
  }
  for (const [id, meta] of fromSteps) {
    if (seen.has(id)) continue;
    result.push({
      id: String(id),
      data: { label: meta.label, sub: meta.sub, selected: selected === id },
      position: { x: 0, y: 0 },
      type: "default",
    });
  }
  return result;
}

function buildEdges(steps: WalkthroughStep[]): Edge[] {
  const seen = new Set<string>();
  const edges: Edge[] = [];
  for (const s of steps) {
    if (!s.edge) continue;
    const id = `${s.edge.fromSymbolId}->${s.edge.toSymbolId}:${s.edge.kind}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const inferred = s.edge.resolution === "inferred";
    edges.push({
      id,
      source: String(s.edge.fromSymbolId),
      target: String(s.edge.toSymbolId),
      animated: inferred,
      label: s.edge.kind,
      ...(inferred ? { style: { strokeDasharray: "4 2" } } : {}),
    });
  }
  return edges;
}

export function GraphView(props: GraphViewProps): React.ReactElement {
  return (
    <ReactFlowProvider>
      <GraphViewInner {...props} />
    </ReactFlowProvider>
  );
}

function GraphViewInner({
  nodes,
  steps,
  selectedSymbolId,
  onPick,
  onZoom,
}: GraphViewProps): React.ReactElement {
  const flow = useReactFlow();
  const stepBySymbol = useMemo(() => {
    const m = new Map<number, WalkthroughStep>();
    for (const s of steps) m.set(s.symbolId, s);
    return m;
  }, [steps]);

  const { laidOutNodes, edges } = useMemo(() => {
    const raw = buildNodes(nodes, steps, selectedSymbolId);
    const e = buildEdges(steps);
    return { laidOutNodes: dagreLayout(raw, e), edges: e };
  }, [nodes, steps, selectedSymbolId]);

  const styled = useMemo(
    () =>
      laidOutNodes.map((n) => ({
        ...n,
        data: { ...n.data, label: `${n.data.label}\n${n.data.sub ?? ""}` },
        style: {
          background: n.data.selected ? "#1f3a52" : "#161b22",
          border: n.data.selected ? "1px solid #58a6ff" : "1px solid #30363d",
          color: "#e6edf3",
          fontSize: 12,
          whiteSpace: "pre" as const,
        },
      })),
    [laidOutNodes]
  );

  useEffect(() => {
    if (selectedSymbolId == null) return;
    const target = laidOutNodes.find((n) => Number.parseInt(n.id, 10) === selectedSymbolId);
    if (!target) return;
    const w = (target.width ?? 150) / 2;
    const h = (target.height ?? 40) / 2;
    flow.setCenter(target.position.x + w, target.position.y + h, {
      duration: 350,
      zoom: flow.getZoom(),
    });
  }, [selectedSymbolId, laidOutNodes, flow]);

  const handleClick: NodeMouseHandler = (_, n) => {
    const id = Number.parseInt(n.id, 10);
    onPick(id);
  };
  const handleDouble: NodeMouseHandler = (_, n) => {
    const id = Number.parseInt(n.id, 10);
    const step = stepBySymbol.get(id);
    if (step) onZoom(step);
  };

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
