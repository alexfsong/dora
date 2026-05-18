import { useEffect, useState } from "react";
import { api, type SourceSlice } from "./api.js";

export interface SourcePanelProps {
  readonly filePath: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly contextLines?: number;
}

export function SourcePanel({
  filePath,
  startLine,
  endLine,
  contextLines = 3,
}: SourcePanelProps): React.ReactElement {
  const [src, setSrc] = useState<SourceSlice | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setSrc(null);
    setErr(null);
    api
      .source(filePath, startLine, endLine, contextLines)
      .then(setSrc)
      .catch((e: Error) => setErr(e.message));
  }, [filePath, startLine, endLine, contextLines]);

  if (err) return <div style={{ color: "#f85149" }}>source error: {err}</div>;
  if (!src) return <div style={{ color: "#8b949e" }}>loading…</div>;

  const lines = src.text.split("\n");
  return (
    <pre style={{ margin: 0, padding: 8, fontSize: 12, lineHeight: "16px" }}>
      <div style={{ color: "#8b949e", marginBottom: 4 }}>
        {src.filePath}:{src.highlight.startLine}-{src.highlight.endLine} of {src.totalLines}
      </div>
      {lines.map((line, i) => {
        const lineNo = src.startLine + i;
        const inHi = lineNo >= src.highlight.startLine && lineNo <= src.highlight.endLine;
        return (
          <div
            key={lineNo}
            style={{
              background: inHi ? "rgba(88, 166, 255, 0.12)" : "transparent",
              display: "grid",
              gridTemplateColumns: "4ch 1fr",
              gap: 8,
            }}
          >
            <span style={{ color: "#6e7681", textAlign: "right", userSelect: "none" }}>
              {lineNo}
            </span>
            <span>{line || " "}</span>
          </div>
        );
      })}
    </pre>
  );
}
