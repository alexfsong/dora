import { useEffect, useState } from "react";
import { api, type EntryPoint } from "../api.js";

export interface EntryPointsViewProps {
  readonly onPick: (symbolId: number) => void;
}

export function EntryPointsView({ onPick }: EntryPointsViewProps): React.ReactElement {
  const [entries, setEntries] = useState<EntryPoint[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .entryPoints()
      .then((r) => setEntries(r.entries))
      .catch((e: Error) => setErr(e.message));
  }, []);

  if (err) return <div style={{ color: "#f85149", padding: 12 }}>{err}</div>;
  return (
    <div style={{ padding: 12, overflow: "auto", height: "100%" }}>
      <div style={{ color: "#8b949e", marginBottom: 8, fontSize: 12 }}>
        {entries.length} entry points
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: "left", color: "#8b949e", borderBottom: "1px solid #30363d" }}>
            <th style={{ padding: "4px 8px" }}>name</th>
            <th style={{ padding: "4px 8px" }}>kind</th>
            <th style={{ padding: "4px 8px" }}>source</th>
            <th style={{ padding: "4px 8px" }}>framework</th>
            <th style={{ padding: "4px 8px" }}>span</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr
              key={e.symbolId}
              onClick={() => onPick(e.symbolId)}
              style={{ cursor: "pointer", borderBottom: "1px solid #21262d" }}
            >
              <td style={{ padding: "4px 8px" }}>{e.fqName ?? e.name ?? `#${e.symbolId}`}</td>
              <td style={{ padding: "4px 8px", color: "#8b949e" }}>{e.entryKind}</td>
              <td style={{ padding: "4px 8px", color: "#8b949e" }}>{e.source}</td>
              <td style={{ padding: "4px 8px", color: "#8b949e" }}>{e.framework ?? "—"}</td>
              <td style={{ padding: "4px 8px", color: "#8b949e", fontSize: 11 }}>
                {e.span ? `${e.span.filePath}:${e.span.startLine}` : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
