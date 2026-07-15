import { useEffect, useMemo, useRef, useState } from "react";
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
} from "d3-force";
import { api } from "./api";
import { colorForKind, kindsPresent } from "./layers";
import type { GraphData } from "./types";

interface SimNode {
  id: string;
  label: string;
  kind?: string;
  status: string;
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
}
interface SimLink {
  id: string;
  source: string | SimNode;
  target: string | SimNode;
  kind?: string;
}

/** Circle badge: initials of up to 3 words (disambiguates e.g. "Supply Constraint" vs "Supply Chain Manager"). */
function initials(label: string): string {
  return label.split(/\s+/).slice(0, 3).map((w) => w[0]?.toUpperCase() ?? "").join("");
}
/** Short edge label — just the predicate, from the relationship id (`rel.reports_to` → "reports to"). */
function edgeLabel(id: string): string {
  return id.replace(/^rel\./, "").replace(/_/g, " ");
}

export function GraphView(props: { onSelect: (id: string) => void; selectedId: string | null }) {
  const [data, setData] = useState<GraphData | null>(null);
  const [layer, setLayer] = useState<string | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [, setFrame] = useState(0);
  const [t, setT] = useState({ x: 0, y: 0, k: 1 });
  const [hovered, setHovered] = useState<string | null>(null);

  const wrap = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const linksRef = useRef<SimLink[]>([]);
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const fitRef = useRef<() => void>(() => {});
  const drag = useRef<{ node?: SimNode; downX: number; downY: number; moved: boolean; pan?: boolean } | null>(null);

  useEffect(() => {
    api.graph().then(setData);
  }, []);

  useEffect(() => {
    const measure = () => {
      if (wrap.current) setSize({ w: wrap.current.clientWidth, h: wrap.current.clientHeight });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const filtered = useMemo(() => {
    if (!data) return { nodes: [], edges: [] };
    if (!layer) return data;
    const edges = data.edges.filter((e) => e.kind === layer);
    const keep = new Set<string>(data.nodes.filter((n) => n.kind === layer).map((n) => n.id));
    for (const e of edges) {
      keep.add(e.subject);
      keep.add(e.object);
    }
    return { nodes: data.nodes.filter((n) => keep.has(n.id)), edges };
  }, [data, layer]);

  useEffect(() => {
    simRef.current?.stop();
    if (filtered.nodes.length === 0) {
      nodesRef.current = [];
      linksRef.current = [];
      setFrame((f) => f + 1);
      return;
    }
    const prev = new Map(nodesRef.current.map((n) => [n.id, n]));
    const nodes: SimNode[] = filtered.nodes.map((n) => {
      const p = prev.get(n.id);
      return { ...n, x: p?.x, y: p?.y, fx: p?.fx, fy: p?.fy };
    });
    const ids = new Set(nodes.map((n) => n.id));
    const links: SimLink[] = filtered.edges
      .filter((e) => ids.has(e.subject) && ids.has(e.object))
      .map((e) => ({ id: e.id, kind: e.kind, source: e.subject, target: e.object }));
    nodesRef.current = nodes;
    linksRef.current = links;

    const fit = () => {
      const ns = nodesRef.current.filter((n) => n.x != null);
      if (!ns.length) return;
      const xs = ns.map((n) => n.x!);
      const ys = ns.map((n) => n.y!);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const pad = 90;
      const gw = (maxX - minX) || 1;
      const gh = (maxY - minY) || 1;
      const k = Math.min(size.w / (gw + pad * 2), size.h / (gh + pad * 2), 1.4);
      setT({ k, x: size.w / 2 - k * ((minX + maxX) / 2), y: size.h / 2 - k * ((minY + maxY) / 2) });
    };
    fitRef.current = fit;

    const sim = forceSimulation<SimNode>(nodes)
      .force("link", forceLink<SimNode, SimLink>(links).id((d) => d.id).distance(155).strength(0.35))
      .force("charge", forceManyBody().strength(-480))
      .force("center", forceCenter(size.w / 2, size.h / 2))
      .force("x", forceX(size.w / 2).strength(0.04))
      .force("y", forceY(size.h / 2).strength(0.04))
      .force("collide", forceCollide(62))
      .on("tick", () => setFrame((f) => f + 1))
      .on("end", () => fit());
    simRef.current = sim;
    return () => {
      sim.stop();
    };
  }, [filtered, size.w, size.h]);

  if (!data) return <div className="empty">Loading graph…</div>;
  if (data.nodes.length === 0) {
    return <div className="empty">No entities yet. Add entity + relationship objects to see the graph.</div>;
  }

  const layers = kindsPresent([...data.nodes.map((n) => n.kind), ...data.edges.map((e) => e.kind)]);
  const countFor = (l: string) =>
    data.nodes.filter((n) => n.kind === l).length + data.edges.filter((e) => e.kind === l).length;

  const toGraph = (cx: number, cy: number) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (cx - r.left - t.x) / t.k, y: (cy - r.top - t.y) / t.k };
  };

  const onDownNode = (e: React.PointerEvent, node: SimNode) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { node, downX: e.clientX, downY: e.clientY, moved: false };
    simRef.current?.alphaTarget(0.2).restart();
    const p = toGraph(e.clientX, e.clientY);
    node.fx = p.x;
    node.fy = p.y;
  };
  const onDownBg = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { downX: e.clientX, downY: e.clientY, moved: false, pan: true };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.downX) + Math.abs(e.clientY - d.downY) > 3) d.moved = true;
    if (d.node) {
      const p = toGraph(e.clientX, e.clientY);
      d.node.fx = p.x;
      d.node.fy = p.y;
    } else if (d.pan) {
      setT((s) => ({ ...s, x: s.x + e.movementX, y: s.y + e.movementY }));
    }
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    simRef.current?.alphaTarget(0);
    if (d && !d.moved && d.node) props.onSelect(d.node.id);
  };
  const onWheel = (e: React.WheelEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const k2 = Math.min(3, Math.max(0.3, t.k * (e.deltaY < 0 ? 1.1 : 0.9)));
    setT((s) => ({ k: k2, x: px - (px - s.x) * (k2 / s.k), y: py - (py - s.y) * (k2 / s.k) }));
  };

  const active = hovered ?? props.selectedId;
  const edgeVisible = (s: SimNode, o: SimNode, id: string) =>
    active === id || active === s.id || active === o.id;

  return (
    <div className="graphwrap">
      <div className="graphbar">
        <button className={`chip ${!layer ? "active" : ""}`} onClick={() => setLayer(null)}>All ({data.nodes.length})</button>
        {layers.map((l) => (
          <button key={l} className={`chip ${layer === l ? "active" : ""}`} style={{ borderColor: colorForKind(l) }} onClick={() => setLayer(layer === l ? null : l)}>
            <span className="dot" style={{ background: colorForKind(l) }} /> {l} ({countFor(l)})
          </button>
        ))}
        <span className="spacer" />
        <button className="chip" onClick={() => fitRef.current()}>Fit view</button>
        <button className="chip" onClick={() => simRef.current?.alphaTarget(0.3).restart()}>Reheat</button>
      </div>

      <div className="graphcanvas" ref={wrap} onPointerDown={onDownBg} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel}>
        <svg width={size.w} height={size.h}>
          <defs>
            <marker id="gv2-arrow" viewBox="0 0 10 10" refX="19" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M1 1L9 5L1 9" fill="none" stroke="context-stroke" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          <g transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
            {linksRef.current.map((e) => {
              const s = e.source as SimNode;
              const o = e.target as SimNode;
              if (s.x == null || o.x == null) return null;
              const col = colorForKind(e.kind);
              const dim = active != null && active !== e.id && active !== s.id && active !== o.id;
              return (
                <g key={e.id} className="gv-edge" onClick={() => props.onSelect(e.id)}
                   onPointerEnter={() => setHovered(e.id)} onPointerLeave={() => setHovered(null)}>
                  <line x1={s.x} y1={s.y} x2={o.x} y2={o.y} stroke={col} strokeWidth="1.6"
                        strokeOpacity={dim ? 0.15 : 0.85} markerEnd="url(#gv2-arrow)" />
                  {edgeVisible(s, o, e.id) && (
                    <text x={(s.x! + o.x!) / 2} y={(s.y! + o.y!) / 2 - 5} textAnchor="middle" className="gv-elabel">
                      {edgeLabel(e.id)}
                    </text>
                  )}
                </g>
              );
            })}
            {nodesRef.current.map((n) => {
              if (n.x == null) return null;
              const col = colorForKind(n.kind);
              const sel = n.id === props.selectedId;
              const dim = active != null && active !== n.id &&
                !linksRef.current.some((l) => (active === (l.source as SimNode).id || active === (l.target as SimNode).id) &&
                  ((l.source as SimNode).id === n.id || (l.target as SimNode).id === n.id));
              return (
                <g key={n.id} className="gv-node" transform={`translate(${n.x},${n.y})`}
                   opacity={dim ? 0.3 : 1}
                   onPointerDown={(e) => onDownNode(e, n)}
                   onPointerEnter={() => setHovered(n.id)} onPointerLeave={() => setHovered(null)}>
                  <circle r={sel ? 22 : 18} fill={col} fillOpacity={n.status === "draft" ? 0.8 : 1}
                          stroke={sel ? "var(--text)" : col} strokeWidth={sel ? 2.5 : 1.5}
                          strokeDasharray={n.status === "draft" ? "4 3" : undefined} />
                  <text textAnchor="middle" dy="4" className="gv-badge">{initials(n.label)}</text>
                  <text textAnchor="middle" dy="34" className="gv-nlabel">{n.label}</text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      <div className="muted graphfoot">
        {filtered.nodes.length} entit{filtered.nodes.length === 1 ? "y" : "ies"} · {filtered.edges.length} relationship
        {filtered.edges.length === 1 ? "" : "s"} · drag to arrange · scroll to zoom · hover for labels · click to inspect
      </div>
    </div>
  );
}
