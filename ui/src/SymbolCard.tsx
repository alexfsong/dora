import { useEffect, useState } from "react";
import { api, type SymbolCard as SymbolCardData, type CardEdge } from "./api.js";

export interface SymbolCardProps {
  readonly symbolId: number;
  readonly onPickSymbol?: ((id: number) => void) | undefined;
}

export function SymbolCard({ symbolId, onPickSymbol }: SymbolCardProps): React.ReactElement {
  const [card, setCard] = useState<SymbolCardData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setCard(null);
    setErr(null);
    api
      .symbolCard(symbolId)
      .then(setCard)
      .catch((e: Error) => setErr(e.message));
  }, [symbolId]);

  if (err) return <div style={{ color: "#f85149", fontSize: 12 }}>card error: {err}</div>;
  if (!card) return <div style={{ color: "#6e7681", fontSize: 12 }}>loading card…</div>;

  return (
    <div
      style={{
        background: "#0d1117",
        border: "1px solid #21262d",
        borderRadius: 6,
        padding: 10,
        marginBottom: 8,
        fontSize: 12,
        lineHeight: 1.5,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <code style={{ color: "#79c0ff", fontSize: 14 }}>{card.symbol.fqName}</code>
        <span style={{ color: "#6e7681" }}>{card.symbol.kind}</span>
        {card.community.label && (
          <span
            title={`subsystem #${card.community.id} (${card.community.siblingCount} symbols)`}
            style={pill("#1f3a52", "#58a6ff")}
          >
            {card.community.label}
          </span>
        )}
        <span
          style={pill("#21262d", "#8b949e")}
          title={`PageRank ${card.importance.score.toExponential(2)}`}
        >
          rank #{card.importance.rank ?? "?"}
        </span>
        <span style={pill("#21262d", "#8b949e")}>
          {card.metrics.lines} ln · in {card.metrics.inDegree} · out {card.metrics.outDegree}
        </span>
      </div>
      {card.signature && (
        <div style={{ margin: "6px 0 0" }}>
          <div
            style={{
              fontSize: 10,
              color: "#79c0ff",
              textTransform: "uppercase",
              letterSpacing: 0.5,
              marginBottom: 2,
            }}
            title="extracted verbatim from source; not LLM-generated"
          >
            signature · from source
          </div>
          <pre
            style={{
              margin: 0,
              padding: "4px 8px",
              background: "#161b22",
              border: "1px solid #21262d",
              borderRadius: 4,
              color: "#c9d1d9",
              fontSize: 12,
              overflow: "auto",
              whiteSpace: "pre-wrap",
            }}
          >
            {card.signature}
          </pre>
        </div>
      )}
      {card.symbol.docComment && (
        <div style={{ margin: "6px 0 0" }}>
          <div
            style={{
              fontSize: 10,
              color: "#7ee787",
              textTransform: "uppercase",
              letterSpacing: 0.5,
              marginBottom: 2,
            }}
            title="extracted verbatim from source; not LLM-generated"
          >
            doc comment · from source
          </div>
          <blockquote
            style={{
              margin: 0,
              padding: "4px 8px",
              background: "#0d1117",
              borderLeft: "3px solid #7ee787",
              color: "#a5d6a7",
              fontSize: 12,
              fontStyle: "italic",
              whiteSpace: "pre-wrap",
            }}
          >
            {card.symbol.docComment}
          </blockquote>
        </div>
      )}

      <div
        style={{
          fontSize: 10,
          color: "#d2a8ff",
          textTransform: "uppercase",
          letterSpacing: 0.5,
          marginTop: 10,
          marginBottom: 2,
        }}
        title="edges from static analysis (tree-sitter + LSP); not LLM-generated"
      >
        edges · from graph
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <CardColumn
          title={`Calls (${card.calls.length})`}
          edges={card.calls}
          onPick={onPickSymbol}
          empty="leaf node"
        />
        <CardColumn
          title={`Called by (${card.calledBy.length})`}
          edges={card.calledBy}
          onPick={onPickSymbol}
          empty="no callers"
        />
      </div>

      {card.tests.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={colHead}>Tests ({card.tests.length})</div>
          <ul style={ulStyle}>
            {card.tests.map((e) => (
              <EdgeRow key={`t-${e.id}`} edge={e} onPick={onPickSymbol} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CardColumn({
  title,
  edges,
  onPick,
  empty,
}: {
  title: string;
  edges: CardEdge[];
  onPick?: ((id: number) => void) | undefined;
  empty: string;
}): React.ReactElement {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={colHead}>{title}</div>
      {edges.length === 0 ? (
        <div style={{ color: "#6e7681", fontStyle: "italic", fontSize: 11 }}>{empty}</div>
      ) : (
        <ul style={ulStyle}>
          {edges.slice(0, 6).map((e) => (
            <EdgeRow key={e.id} edge={e} onPick={onPick} />
          ))}
          {edges.length > 6 && (
            <li style={{ color: "#6e7681", fontStyle: "italic", fontSize: 11 }}>
              +{edges.length - 6} more
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function EdgeRow({
  edge,
  onPick,
}: {
  edge: CardEdge;
  onPick?: ((id: number) => void) | undefined;
}): React.ReactElement {
  return (
    <li
      onClick={onPick ? () => onPick(edge.id) : undefined}
      title={`${edge.filePath}:${edge.startLine} (call site line ${edge.siteStartLine})`}
      style={{
        cursor: onPick ? "pointer" : "default",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      <code style={{ color: "#79c0ff" }}>{edge.name}</code>
      <span style={{ color: "#6e7681", marginLeft: 4, fontSize: 11 }}>
        {edge.filePath.split("/").slice(-2).join("/")}
      </span>
      {edge.resolution === "inferred" && (
        <span style={{ color: "#f0b429", marginLeft: 4, fontSize: 10 }}>~</span>
      )}
    </li>
  );
}

const pill = (bg: string, fg: string): React.CSSProperties => ({
  background: bg,
  color: fg,
  padding: "1px 6px",
  borderRadius: 3,
  fontSize: 10,
});

const colHead: React.CSSProperties = {
  color: "#8b949e",
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: 0.4,
  marginBottom: 2,
};

const ulStyle: React.CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
};
