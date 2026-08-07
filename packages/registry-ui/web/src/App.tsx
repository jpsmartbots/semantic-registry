import { useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { ObjectView } from "./ObjectView";
import { GraphView } from "./GraphView";
import { NewObjectModal } from "./NewObjectModal";
import { ProposeDialog } from "./ProposeDialog";
import { AttemptSwitcher } from "./AttemptSwitcher";
import { Logo } from "./Logo";
import { LAYERS, LAYER_COLORS } from "./layers";
import type { RegistrySnapshot, Schema } from "./types";

const I = {
  list: (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <line x1="4" y1="6" x2="16" y2="6" /><line x1="4" y1="10" x2="16" y2="10" /><line x1="4" y1="14" x2="16" y2="14" />
    </svg>
  ),
  graph: (
    <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="5" cy="6" r="2" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="15" r="2" />
      <line x1="6.7" y1="7" x2="13.3" y2="7.2" /><line x1="5.6" y1="7.8" x2="8.2" y2="13.2" /><line x1="14" y1="8.7" x2="10" y2="13.4" />
    </svg>
  ),
  branch: (
    <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <circle cx="6" cy="5" r="2" /><circle cx="6" cy="15" r="2" /><circle cx="14" cy="7" r="2" />
      <line x1="6" y1="7" x2="6" y2="13" /><path d="M6 11 C6 8 14 10 14 9" />
    </svg>
  ),
  moon: <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><path d="M13 2a8 8 0 105 14 6.5 6.5 0 01-5-14z" /></svg>,
  sun: <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="10" cy="10" r="3.4" /><g><line x1="10" y1="2" x2="10" y2="4"/><line x1="10" y1="16" x2="10" y2="18"/><line x1="2" y1="10" x2="4" y2="10"/><line x1="16" y1="10" x2="18" y2="10"/><line x1="4.2" y1="4.2" x2="5.6" y2="5.6"/><line x1="14.4" y1="14.4" x2="15.8" y2="15.8"/><line x1="4.2" y1="15.8" x2="5.6" y2="14.4"/><line x1="14.4" y1="5.6" x2="15.8" y2="4.2"/></g></svg>,
};

function initials(org: string): string {
  return org.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "•";
}

export function App() {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [snapshot, setSnapshot] = useState<RegistrySnapshot | null>(null);
  const [changes, setChanges] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"list" | "graph">("list");
  const [domainFilter, setDomainFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [showNew, setShowNew] = useState(false);
  const [showPropose, setShowPropose] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(
    () => (localStorage.getItem("registry-theme") as "light" | "dark") || "light",
  );

  const refresh = () => {
    api.registry().then(setSnapshot);
    api.changes().then((c) => setChanges(c.changes)).catch(() => setChanges([]));
  };

  useEffect(() => {
    api.schema().then(setSchema);
    refresh();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("registry-theme", theme);
  }, [theme]);

  const entityIds = useMemo(
    () => (snapshot?.objects.filter((o) => o.type === "entity").map((o) => o.id) ?? []),
    [snapshot],
  );

  if (!schema || !snapshot) return <div className="empty">Loading…</div>;
  const readOnly = snapshot.readOnly;
  const editable = !readOnly;
  const errs = snapshot.problemCounts.errors;
  const statusTitle = `${snapshot.config.org} · ${snapshot.git.branch ?? "no repo"} · ${errs ? `${errs} errors` : "valid"}`;

  const q = search.trim().toLowerCase();
  const objects = snapshot.objects.filter(
    (o) =>
      (!domainFilter || o.domain === domainFilter) &&
      (!typeFilter || o.type === typeFilter) &&
      (!q || o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q)),
  );

  const toggleCheck = (id: string) =>
    setChecked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const allChecked = objects.length > 0 && objects.every((o) => checked.has(o.id));
  const toggleAll = () => setChecked(allChecked ? new Set() : new Set(objects.map((o) => o.id)));

  async function bulkStatus(status: string) {
    await api.bulkPatch([...checked], { status });
    setChecked(new Set());
    refresh();
  }
  async function bulkDelete() {
    if (!confirm(`Delete ${checked.size} object(s)? Removes their YAML files.`)) return;
    for (const id of checked) await api.deleteObject(id);
    if (selectedId && checked.has(selectedId)) setSelectedId(null);
    setChecked(new Set());
    refresh();
  }

  return (
    <div className="shell">
      <nav className="rail">
        <div className="rail-logo" title={statusTitle}><Logo /></div>
        <button className={tab === "list" ? "railbtn active" : "railbtn"} title="Objects" onClick={() => setTab("list")}>{I.list}</button>
        <button className={tab === "graph" ? "railbtn active" : "railbtn"} title="Ontology graph" onClick={() => { setTab("graph"); setSelectedId(null); }}>{I.graph}</button>
        <div className="rail-spacer" />
        <div className={errs ? "rail-status err" : "rail-status ok"} title={statusTitle}><span className="statusdot" /></div>
        {editable && (
          <button className="railbtn changes" title={changes.length ? `${changes.length} pending — Propose changes` : "No pending changes"} onClick={() => setShowPropose(true)}>
            {I.branch}
            {changes.length > 0 && <span className="railbadge">{changes.length}</span>}
          </button>
        )}
        <button className="railbtn" title="Toggle theme" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>{theme === "light" ? I.moon : I.sun}</button>
        <div className="avatar" title={statusTitle}>{initials(snapshot.config.org)}</div>
      </nav>

      {tab === "graph" ? (
        <div className="workspace">
          <div className="main graphmain">
            <GraphView onSelect={setSelectedId} selectedId={selectedId} />
          </div>
          <div className="inspector">
            <div className="legend">
              <div className="ilabel">KG layers</div>
              {LAYERS.map((l) => (
                <div className="legrow" key={l}><span className="dot" style={{ background: LAYER_COLORS[l] }} /> {l}</div>
              ))}
            </div>
            {selectedId ? (
              <>
                <button className="tab" style={{ marginBottom: 12 }} onClick={() => setSelectedId(null)}>× close</button>
                <ObjectView id={selectedId} problems={snapshot.problems} editable={editable} statuses={schema.statuses} entityIds={entityIds} onSaved={refresh} onDeleted={() => { setSelectedId(null); refresh(); }} />
              </>
            ) : (
              <div className="muted" style={{ padding: "12px 0" }}>Click a node or edge to inspect its governed definition.</div>
            )}
          </div>
        </div>
      ) : (
        <div className="workspace">
          <div className="sidebar">
            <div className="attemptbar">
              <AttemptSwitcher
                current={snapshot.git.isRepo ? snapshot.git.branch : null}
                editable={editable}
                onSwitched={() => { setSelectedId(null); setChecked(new Set()); refresh(); }}
              />
            </div>
            <div className="filters">
              <input className="search" value={search} placeholder="Smart search…" onChange={(e) => setSearch(e.target.value)} />
              <div className="filterrow">
                <select value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
                  <option value="">all domains</option>
                  {snapshot.config.domains.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
                <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                  <option value="">all types</option>
                  {schema.types.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              {editable && (
                <div className="filterrow">
                  <label className="selall"><input type="checkbox" checked={allChecked} onChange={toggleAll} /> select all ({objects.length})</label>
                  <button className="tab" onClick={() => setShowNew(true)}>+ New</button>
                </div>
              )}
            </div>

            {editable && checked.size > 0 && (
              <div className="bulkbar">
                <span>{checked.size} selected</span>
                <button className="mini" onClick={() => bulkStatus("approved")}>approve</button>
                <button className="mini" onClick={() => bulkStatus("draft")}>→ draft</button>
                <button className="mini" onClick={() => bulkStatus("deprecated")}>deprecate</button>
                <button className="mini danger" onClick={bulkDelete}>delete</button>
              </div>
            )}

            <ul className="olist">
              {objects.map((o) => (
                <li key={o.id} className={o.id === selectedId ? "active" : ""} onClick={() => setSelectedId(o.id)}>
                  {editable && (
                    <input type="checkbox" className="rowcheck" checked={checked.has(o.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleCheck(o.id)} />
                  )}
                  <div className="oinfo">
                    <div className="olabel">{o.label}</div>
                    <div className="oid">{o.id}</div>
                    <div className="ometa">{o.type} · v{o.version} · {o.status}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="main">
            {selectedId ? (
              <ObjectView id={selectedId} problems={snapshot.problems} editable={editable} statuses={schema.statuses} entityIds={entityIds} onSaved={refresh} onDeleted={() => { setSelectedId(null); refresh(); }} />
            ) : (
              <div className="empty">
                {editable
                  ? "Select an object to edit, or create a new one. Edits stay in your working tree until you Propose them."
                  : "Select an object to view. This UI is read-only — author on the terminal with "}
                {!editable && <code>registry</code>}
              </div>
            )}
          </div>
        </div>
      )}

      {showNew && (
        <NewObjectModal
          schema={schema}
          domains={snapshot.config.domains}
          onClose={() => setShowNew(false)}
          onCreated={(id) => { setShowNew(false); setSelectedId(id); refresh(); }}
        />
      )}
      {showPropose && (
        <ProposeDialog
          branch={snapshot.git.branch}
          hasRemote={snapshot.git.hasRemote}
          changes={changes}
          onClose={() => setShowPropose(false)}
          onProposed={() => { setShowPropose(false); refresh(); }}
        />
      )}
    </div>
  );
}
