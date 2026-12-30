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
import { Icon } from "./ui";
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
      const el = wrap.current;
      if (!el || !el.clientWidth || !el.clientHeight) return;
      setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    };
    measure();
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" && wrap.current ? new ResizeObserver(measure) : null;
    if (ro && wrap.current) ro.observe(wrap.current);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [data]);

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
  // The highlighted neighbourhood: a node plus its direct neighbours, or an edge plus its endpoints.
  const near = new Set<string>();
  if (active != null) {
    near.add(active);
    for (const l of linksRef.current) {
      const s = (l.source as SimNode).id;
      const o = (l.target as SimNode).id;
      if (l.id === active || s === active || o === active) {
        near.add(l.id);
        near.add(s);
        near.add(o);
      }
    }
  }
  const zoom = (f: number) =>
    setT((s) => {
      const k2 = Math.min(3, Math.max(0.3, s.k * f));
      const cx = size.w / 2, cy = size.h / 2;
      return { k: k2, x: cx - (cx - s.x) * (k2 / s.k), y: cy - (cy - s.y) * (k2 / s.k) };
    });
  const hasDraft = filtered.nodes.some((n) => n.status === "draft");

  return (
    <div className="graphwrap">
      <div className="graphbar">
        <span className="graphbar-l">Layer</span>
        <button className={`fchip ${!layer ? "active" : ""}`} onClick={() => setLayer(null)}>All <span className="count">{data.nodes.length}</span></button>
        {layers.map((l) => (
          <button key={l} className={`fchip ${layer === l ? "active" : ""}`} onClick={() => setLayer(layer === l ? null : l)}>
            <span className="dot" style={{ background: colorForKind(l) }} /> {l} <span className="count">{countFor(l)}</span>
          </button>
        ))}
        <span className="spacer" />
        <span className="muted small graphstat">
          {filtered.nodes.length} entit{filtered.nodes.length === 1 ? "y" : "ies"} · {filtered.edges.length} relationship{filtered.edges.length === 1 ? "" : "s"}
        </span>
        <button className="btn sm" onClick={() => simRef.current?.alpha(0.6).alphaTarget(0).restart()}><Icon.refresh size={13} /> Re-layout</button>
      </div>

      <div className="graphcanvas" ref={wrap} onPointerDown={onDownBg} onPointerMove={onMove} onPointerUp={onUp} onWheel={onWheel}
           style={{ backgroundPosition: `${t.x}px ${t.y}px`, backgroundSize: `${22 * t.k}px ${22 * t.k}px` }}>
        <svg width={size.w} height={size.h}>
          <defs>
            <marker id="gv2-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto">
              <path d="M2 1.5L9 5L2 8.5" fill="none" stroke="context-stroke" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          <g transform={`translate(${t.x},${t.y}) scale(${t.k})`}>
            {linksRef.current.map((e) => {
              const s = e.source as SimNode;
              const o = e.target as SimNode;
              if (s.x == null || o.x == null) return null;
              const col = colorForKind(e.kind);
              const on = active != null && near.has(e.id);
              const dim = active != null && !on;
              const text = edgeLabel(e.id);
              // Slide the label toward the far end when tracing a node, so a hub's labels fan out instead of piling up.
              const at = active === s.id ? 0.64 : active === o.id ? 0.36 : 0.5;
              const mx = s.x! + (o.x! - s.x!) * at, my = s.y! + (o.y! - s.y!) * at;
              const tw = text.length * 5.6 + 12;
              // Stop the line at the node rims so the arrowhead is not hidden under the target disc.
              const dx = o.x! - s.x!, dy = o.y! - s.y!;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len, uy = dy / len;
              const x1 = s.x! + ux * Math.min(19, len / 2), y1 = s.y! + uy * Math.min(19, len / 2);
              const x2 = o.x! - ux * Math.min(21, len / 2), y2 = o.y! - uy * Math.min(21, len / 2);
              return (
                <g key={e.id} className="gv-edge" onClick={() => props.onSelect(e.id)}
                   onPointerEnter={() => setHovered(e.id)} onPointerLeave={() => setHovered(null)}>
                  <line x1={s.x} y1={s.y} x2={o.x} y2={o.y} stroke="transparent" strokeWidth="12" />
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={col} strokeWidth={on ? 2 : 1.3}
                        opacity={dim ? 0.12 : on ? 0.95 : 0.6} markerEnd="url(#gv2-arrow)" />
                  {on && (
                    <g className="gv-elabel">
                      <rect x={mx - tw / 2} y={my - 8.5} width={tw} height={17} rx={8.5} stroke={col} />
                      <text x={mx} y={my + 3.5} textAnchor="middle">{text}</text>
                    </g>
                  )}
                </g>
              );
            })}
            {nodesRef.current.map((n) => {
              if (n.x == null) return null;
              const col = colorForKind(n.kind);
              const sel = n.id === props.selectedId;
              const dim = active != null && !near.has(n.id);
              const draft = n.status === "draft";
              return (
                <g key={n.id} className={dim ? "gv-node dim" : "gv-node"} transform={`translate(${n.x},${n.y})`}
                   onPointerDown={(e) => onDownNode(e, n)}
                   onPointerEnter={() => setHovered(n.id)} onPointerLeave={() => setHovered(null)}>
                  <title>{n.label} · {n.id}</title>
                  {(sel || hovered === n.id) && <circle r={25} className={sel ? "gv-ring sel" : "gv-ring"} stroke={col} />}
                  <circle r={18} className="gv-disc" fill={draft ? "var(--surface)" : col} stroke={col}
                          strokeWidth={draft ? 1.6 : 0} strokeDasharray={draft ? "4 3" : undefined} />
                  <text textAnchor="middle" dy="4" className="gv-badge" fill={draft ? col : "#fff"}>{initials(n.label)}</text>
                  <text textAnchor="middle" dy="35" className="gv-nlabel">{n.label}</text>
                </g>
              );
            })}
          </g>
        </svg>

        <div className="gv-legend" onPointerDown={(e) => e.stopPropagation()}>
          <div className="gv-legend-h">Legend</div>
          {(layers.length ? layers : []).map((l) => (
            <div className="legrow" key={l}><span className="dot" style={{ background: colorForKind(l) }} /> {l}</div>
          ))}
          {data.nodes.some((n) => !n.kind) && <div className="legrow"><span className="dot" style={{ background: colorForKind(undefined) }} /> unclassified</div>}
          <div className="legsep" />
          <div className="legrow"><span className="legdisc solid" /> approved</div>
          {hasDraft && <div className="legrow"><span className="legdisc dashed" /> draft</div>}
          <div className="legrow"><span className="legline" /> relationship</div>
        </div>

        <div className="gv-zoom" onPointerDown={(e) => e.stopPropagation()}>
          <button title="Zoom in" onClick={() => zoom(1.2)}><Icon.plus size={14} /></button>
          <button title="Zoom out" onClick={() => zoom(1 / 1.2)}><Icon.minus size={14} /></button>
          <button title="Fit to view" onClick={() => fitRef.current()}><Icon.fit size={14} /></button>
        </div>

        <div className="gv-hint">Drag to arrange · scroll to zoom · hover to trace neighbours · click to open</div>
      </div>
    </div>
  );
}
