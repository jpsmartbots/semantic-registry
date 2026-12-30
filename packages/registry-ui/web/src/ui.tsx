import { useState } from "react";
import type { ObjectStatus } from "./types";

/** Small stroke icons (16px grid), drawn for this app. */
function Svg(props: { size?: number; children: React.ReactNode; sw?: number }) {
  const s = props.size ?? 16;
  return (
    <svg className="ico" viewBox="0 0 16 16" width={s} height={s} fill="none" stroke="currentColor"
         strokeWidth={props.sw ?? 1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {props.children}
    </svg>
  );
}
type IconProps = { size?: number };

export const Icon = {
  catalog: (p: IconProps) => <Svg {...p}><path d="M2.5 3.5h4l1.5 1.5h5.5v7.5h-11z" /><path d="M2.5 7.5h11" /></Svg>,
  graph: (p: IconProps) => <Svg {...p}><circle cx="4" cy="4.5" r="1.8" /><circle cx="12" cy="5.5" r="1.8" /><circle cx="7" cy="12" r="1.8" /><path d="M5.7 4.8l4.5.5M4.7 6.2l1.6 4.1M10.9 7l-2.8 3.6" /></Svg>,
  search: (p: IconProps) => <Svg {...p}><circle cx="7" cy="7" r="4.2" /><path d="M10.2 10.2l3.3 3.3" /></Svg>,
  plus: (p: IconProps) => <Svg {...p}><path d="M8 3.5v9M3.5 8h9" /></Svg>,
  minus: (p: IconProps) => <Svg {...p}><path d="M3.5 8h9" /></Svg>,
  close: (p: IconProps) => <Svg {...p}><path d="M4 4l8 8M12 4l-8 8" /></Svg>,
  chevron: (p: IconProps) => <Svg {...p}><path d="M6 4l4 4-4 4" /></Svg>,
  branch: (p: IconProps) => <Svg {...p}><circle cx="4.5" cy="3.5" r="1.6" /><circle cx="4.5" cy="12.5" r="1.6" /><circle cx="11.5" cy="5.5" r="1.6" /><path d="M4.5 5.1v5.8M11.5 7.1c0 2.4-7 1.4-7 3.8" /></Svg>,
  copy: (p: IconProps) => <Svg {...p}><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2a1 1 0 00-1-1h-6a1 1 0 00-1 1v6a1 1 0 001 1h2" /></Svg>,
  check: (p: IconProps) => <Svg {...p}><path d="M3.5 8.5l3 3 6-7" /></Svg>,
  panel: (p: IconProps) => <Svg {...p}><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M6.5 3v10" /></Svg>,
  moon: (p: IconProps) => <Svg {...p}><path d="M13 9.5A5.5 5.5 0 116.5 3 4.5 4.5 0 0013 9.5z" /></Svg>,
  sun: (p: IconProps) => <Svg {...p}><circle cx="8" cy="8" r="2.6" /><path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M3.6 12.4l1-1M11.4 4.6l1-1" /></Svg>,
  fit: (p: IconProps) => <Svg {...p}><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" /></Svg>,
  refresh: (p: IconProps) => <Svg {...p}><path d="M13 8a5 5 0 11-1.6-3.7" /><path d="M13 2.5v2.8h-2.8" /></Svg>,
  arrow: (p: IconProps) => <Svg {...p}><path d="M3 8h10M9.5 4.5L13 8l-3.5 3.5" /></Svg>,
  open: (p: IconProps) => <Svg {...p}><path d="M9 3h4v4M13 3L7.5 8.5M11.5 9.5v3a1 1 0 01-1 1h-7a1 1 0 01-1-1v-7a1 1 0 011-1h3" /></Svg>,
  warn: (p: IconProps) => <Svg {...p}><path d="M8 2.5l6 10.5H2z" /><path d="M8 6.5v3M8 11.3v.2" /></Svg>,
  ban: (p: IconProps) => <Svg {...p}><circle cx="8" cy="8" r="5.5" /><path d="M4.2 4.2l7.6 7.6" /></Svg>,
  file: (p: IconProps) => <Svg {...p}><path d="M4 2.5h5l3 3v8H4z" /><path d="M9 2.5v3h3" /></Svg>,
  domain: (p: IconProps) => <Svg {...p}><path d="M8 2.5l5.5 2.7L8 7.9 2.5 5.2z" /><path d="M2.5 8l5.5 2.7L13.5 8M2.5 10.8l5.5 2.7 5.5-2.7" /></Svg>,
  // object types
  entity: (p: IconProps) => <Svg {...p}><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M6.5 6.5V13" /></Svg>,
  relationship: (p: IconProps) => <Svg {...p}><circle cx="4" cy="8" r="2" /><circle cx="12" cy="8" r="2" /><path d="M6 8h4" /></Svg>,
  term: (p: IconProps) => <Svg {...p}><path d="M3 3.5h4.5c.6 0 .5 1 .5 1s-.1-1 .5-1H13v8.5H8.7c-.5 0-.7.5-.7.5s-.2-.5-.7-.5H3z" /><path d="M8 4.5V12" /></Svg>,
  metric: (p: IconProps) => <Svg {...p}><path d="M2.5 13.5h11" /><path d="M4.5 11V8M8 11V4M11.5 11V6.5" /></Svg>,
  view: (p: IconProps) => <Svg {...p}><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></Svg>,
  rule: (p: IconProps) => <Svg {...p}><path d="M8 2.2l4.8 1.8v3.6c0 3-2 5.1-4.8 6.2-2.8-1.1-4.8-3.2-4.8-6.2V4z" /><path d="M5.8 8l1.6 1.6 2.9-3.2" /></Svg>,
  agent: (p: IconProps) => <Svg {...p}><rect x="3" y="5.5" width="10" height="7.5" rx="2" /><path d="M8 5.5V3M6 9v1M10 9v1" /><circle cx="8" cy="2.5" r=".6" /></Svg>,
  source: (p: IconProps) => <Svg {...p}><ellipse cx="8" cy="4.2" rx="4.8" ry="1.9" /><path d="M3.2 4.2v7.6c0 1 2.1 1.9 4.8 1.9s4.8-.9 4.8-1.9V4.2M3.2 8c0 1 2.1 1.9 4.8 1.9s4.8-.9 4.8-1.9" /></Svg>,
  feedback: (p: IconProps) => <Svg {...p}><path d="M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z" /></Svg>,
  generic: (p: IconProps) => <Svg {...p}><rect x="3" y="3" width="10" height="10" rx="2" /></Svg>,
};

export interface TypeMeta {
  label: string;
  plural: string;
  color: string;
  icon: (p: IconProps) => JSX.Element;
}

const TYPE_META: Record<string, TypeMeta> = {
  entity: { label: "Entity", plural: "Entities", color: "#2272B4", icon: Icon.entity },
  relationship: { label: "Relationship", plural: "Relationships", color: "#0E8A7D", icon: Icon.relationship },
  business_term: { label: "Business term", plural: "Business terms", color: "#7849B8", icon: Icon.term },
  metric: { label: "Metric", plural: "Metrics", color: "#C4570B", icon: Icon.metric },
  metric_view: { label: "Metric view", plural: "Metric views", color: "#0F7FA8", icon: Icon.view },
  business_rule: { label: "Business rule", plural: "Business rules", color: "#B4234A", icon: Icon.rule },
  agent_contract: { label: "Agent contract", plural: "Agent contracts", color: "#5B5BD6", icon: Icon.agent },
  source_mapping: { label: "Source mapping", plural: "Source mappings", color: "#5F7281", icon: Icon.source },
  feedback_signal: { label: "Feedback signal", plural: "Feedback signals", color: "#8A6D00", icon: Icon.feedback },
};

/** Type presentation; unknown types get a humanised label and a neutral icon. */
export function typeMeta(type: string): TypeMeta {
  const known = TYPE_META[type];
  if (known) return known;
  const label = (type || "object").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
  return { label, plural: `${label}s`, color: "#5F7281", icon: Icon.generic };
}

export function TypeIcon(props: { type: string; size?: number; boxed?: boolean }) {
  const m = typeMeta(props.type);
  const I = m.icon;
  if (props.boxed) {
    return <span className="typebox" style={{ "--c": m.color } as React.CSSProperties}><I size={props.size ?? 18} /></span>;
  }
  return <span className="typeico" style={{ color: m.color }}><I size={props.size ?? 16} /></span>;
}

export function TypeChip(props: { type: string }) {
  const m = typeMeta(props.type);
  const I = m.icon;
  return (
    <span className="typechip" style={{ "--c": m.color } as React.CSSProperties}>
      <I size={13} /> {m.label}
    </span>
  );
}

export function StatusPill(props: { status: ObjectStatus | string }) {
  return <span className={`pill st-${props.status}`}><span className="pilldot" />{props.status}</span>;
}

export function CopyButton(props: { text: string; title?: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(props.text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = props.text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch { /* clipboard unavailable */ }
      ta.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1300);
  };
  return (
    <button type="button" className={props.label ? "copybtn withlabel" : "copybtn"} title={props.title ?? "Copy"} onClick={copy}>
      {done ? <Icon.check size={14} /> : <Icon.copy size={14} />}
      {props.label && <span>{done ? "Copied" : props.label}</span>}
    </button>
  );
}
