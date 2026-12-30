import { useEffect, useMemo, useRef } from "react";
import { Icon, TypeIcon, typeMeta } from "./ui";
import type { ObjectSummary } from "./types";

export interface TreeDomain {
  domain: string;
  count: number;
  types: { type: string; objects: ObjectSummary[] }[];
}

/** Group objects as domain > type > object, in config/schema order. */
export function buildTree(objects: ObjectSummary[], domains: string[], types: string[]): TreeDomain[] {
  const domainOrder = [...domains, ...[...new Set(objects.map((o) => o.domain))].filter((d) => !domains.includes(d)).sort()];
  const typeOrder = [...types, ...[...new Set(objects.map((o) => o.type))].filter((t) => !types.includes(t)).sort()];
  return domainOrder.map((domain) => {
    const mine = objects.filter((o) => o.domain === domain);
    return {
      domain,
      count: mine.length,
      types: typeOrder
        .map((type) => ({
          type,
          objects: mine.filter((o) => o.type === type).sort((a, b) => a.label.localeCompare(b.label)),
        }))
        .filter((t) => t.objects.length > 0),
    };
  });
}

export const domainKey = (d: string) => `d:${d}`;
export const typeKey = (d: string, t: string) => `t:${d}/${t}`;

export function CatalogTree(props: {
  objects: ObjectSummary[];
  domains: string[];
  types: string[];
  selectedId: string | null;
  filter: string;
  onFilter: (v: string) => void;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  onSelect: (id: string) => void;
  onCollapse: () => void;
  onExpandAll: (keys: string[]) => void;
}) {
  const q = props.filter.trim().toLowerCase();
  const visible = useMemo(
    () => (q ? props.objects.filter((o) => o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q)) : props.objects),
    [props.objects, q],
  );
  const tree = useMemo(() => buildTree(visible, props.domains, props.types), [visible, props.domains, props.types]);
  const shown = q ? tree.filter((d) => d.count > 0) : tree;
  const isOpen = (key: string) => (q ? true : props.expanded.has(key));
  const allKeys = tree.flatMap((d) => [domainKey(d.domain), ...d.types.map((t) => typeKey(d.domain, t.type))]);
  const anyOpen = allKeys.some((k) => props.expanded.has(k));

  // Keep the selected object visible when it was opened from search, lineage or the graph.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.querySelector(".trow.active")?.scrollIntoView({ block: "nearest" });
  }, [props.selectedId, props.expanded]);

  return (
    <aside className="tree">
      <div className="tree-h">
        <span className="tree-title">Catalog</span>
        <span className="count">{props.objects.length}</span>
        <span className="spacer" />
        <button className="iconbtn" title={anyOpen ? "Collapse all" : "Expand all"} onClick={() => props.onExpandAll(anyOpen ? [] : allKeys)}>
          <span className={anyOpen ? "rot90" : ""}><Icon.chevron size={13} /></span>
        </button>
        <button className="iconbtn" title="Hide catalog tree" onClick={props.onCollapse}><Icon.panel size={15} /></button>
      </div>
      <div className="tree-filter">
        <Icon.search size={14} />
        <input value={props.filter} placeholder="Filter objects…" aria-label="Filter catalog tree" onChange={(e) => props.onFilter(e.target.value)} />
        {props.filter && <button className="iconbtn" title="Clear filter" onClick={() => props.onFilter("")}><Icon.close size={11} /></button>}
      </div>

      <div className="tree-body" role="tree" ref={body}>
        {shown.length === 0 && <div className="tree-empty">No objects match “{props.filter}”.</div>}
        {shown.map((d) => {
          const dOpen = isOpen(domainKey(d.domain));
          return (
            <div key={d.domain} className="tnode">
              <button className="trow lvl0" aria-expanded={dOpen} onClick={() => props.onToggle(domainKey(d.domain))}>
                <span className={dOpen ? "caret open" : "caret"}><Icon.chevron size={12} /></span>
                <span className="tico dom"><Icon.domain size={15} /></span>
                <span className="tlabel">{d.domain}</span>
                <span className="tcount">{d.count}</span>
              </button>
              {dOpen && d.types.length === 0 && <div className="tree-empty lvl1">No objects yet</div>}
              {dOpen && d.types.map((t) => {
                const key = typeKey(d.domain, t.type);
                const tOpen = isOpen(key);
                return (
                  <div key={t.type}>
                    <button className="trow lvl1" aria-expanded={tOpen} onClick={() => props.onToggle(key)}>
                      <span className={tOpen ? "caret open" : "caret"}><Icon.chevron size={12} /></span>
                      <TypeIcon type={t.type} size={15} />
                      <span className="tlabel">{typeMeta(t.type).plural}</span>
                      <span className="tcount">{t.objects.length}</span>
                    </button>
                    {tOpen && t.objects.map((o) => (
                      <button key={o.id} className={o.id === props.selectedId ? "trow lvl2 active" : "trow lvl2"} title={`${o.id} · ${o.status}`}
                              onClick={() => props.onSelect(o.id)}>
                        <span className="tlabel">{o.label}</span>
                        <span className={`sdot st-${o.status}`} />
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
