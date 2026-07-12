import { useEffect, useState } from "react";
import { api } from "./api";
import type { GraphData } from "./types";

const W = 900;
const H = 620;
const CX = W / 2;
const CY = H / 2;

function layout(n: number): { x: number; y: number }[] {
  if (n === 0) return [];
  if (n === 1) return [{ x: CX, y: CY }];
  const r = Math.min(W, H) / 2 - 120;
  return Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n - Math.PI / 2;
    return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) };
  });
}

export function GraphView(props: { onSelect: (id: string) => void }) {
  const [data, setData] = useState<GraphData | null>(null);
  useEffect(() => {
    api.graph().then(setData);
  }, []);

  if (!data) return <div className="empty">Loading graph…</div>;
  if (data.nodes.length === 0) {
    return <div className="empty">No entities yet. Add entity + relationship objects to see the graph.</div>;
  }

  const pos = new Map(data.nodes.map((nd, i) => [nd.id, layout(data.nodes.length)[i]!]));

  return (
    <div className="graphwrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="graph" role="img" aria-label="Ontology graph">
        <defs>
          <marker id="gv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M1 1L9 5L1 9" fill="none" stroke="var(--muted)" strokeWidth="1.5" />
          </marker>
        </defs>

        {data.edges.map((e) => {
          const s = pos.get(e.subject);
          const o = pos.get(e.object);
          if (!s || !o) return null;
          const dash = e.status === "draft" ? "5 4" : undefined;
          if (e.subject === e.object) {
            const lx = s.x, ly = s.y - 46;
            return (
              <g key={e.id} className="gv-edge" onClick={() => props.onSelect(e.id)}>
                <path d={`M ${s.x - 14} ${s.y - 24} C ${s.x - 60} ${s.y - 90}, ${s.x + 60} ${s.y - 90}, ${s.x + 14} ${s.y - 24}`}
                  fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray={dash} markerEnd="url(#gv-arrow)" />
                <text x={lx} y={ly} textAnchor="middle" className="gv-elabel">{e.label}</text>
              </g>
            );
          }
          const mx = (s.x + o.x) / 2;
          const my = (s.y + o.y) / 2;
          return (
            <g key={e.id} className="gv-edge" onClick={() => props.onSelect(e.id)}>
              <line x1={s.x} y1={s.y} x2={o.x} y2={o.y} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray={dash} markerEnd="url(#gv-arrow)" />
              <text x={mx} y={my - 6} textAnchor="middle" className="gv-elabel">{e.label}</text>
            </g>
          );
        })}

        {data.nodes.map((nd) => {
          const p = pos.get(nd.id)!;
          const draft = nd.status === "draft";
          return (
            <g key={nd.id} className={`gv-node ${draft ? "draft" : ""}`} onClick={() => props.onSelect(nd.id)}>
              <circle cx={p.x} cy={p.y} r="26" strokeDasharray={draft ? "5 4" : undefined} />
              <text x={p.x} y={p.y + 44} textAnchor="middle" className="gv-nlabel">{nd.label}</text>
            </g>
          );
        })}
      </svg>
      <div className="muted" style={{ padding: "0 20px 16px", display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
        <span>{data.nodes.length} entit{data.nodes.length === 1 ? "y" : "ies"} · {data.edges.length} relationship{data.edges.length === 1 ? "" : "s"}</span>
        <span className="gv-key"><span className="gv-swatch solid" /> governed</span>
        <span className="gv-key"><span className="gv-swatch dashed" /> draft (captured, awaiting ratification)</span>
        <span>· click a node or edge to view its definition.</span>
      </div>
    </div>
  );
}
