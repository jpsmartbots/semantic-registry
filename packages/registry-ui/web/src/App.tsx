import { useEffect, useState } from "react";
import { api } from "./api";
import { ObjectView } from "./ObjectView";
import { GraphView } from "./GraphView";
import { LAYERS, LAYER_COLORS } from "./layers";
import type { RegistrySnapshot, Schema } from "./types";

export function App() {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [snapshot, setSnapshot] = useState<RegistrySnapshot | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"list" | "graph">("list");
  const [domainFilter, setDomainFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">(
    () => (localStorage.getItem("registry-theme") as "light" | "dark") || "light",
  );

  useEffect(() => {
    api.schema().then(setSchema);
    api.registry().then(setSnapshot);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("registry-theme", theme);
  }, [theme]);

  if (!schema || !snapshot) return <div className="empty">Loading…</div>;

  const objects = snapshot.objects.filter(
    (o) => (!domainFilter || o.domain === domainFilter) && (!typeFilter || o.type === typeFilter),
  );

  return (
    <div className="app">
      <div className="topbar">
        <h1>Semantic Registry</h1>
        <span className="org">{snapshot.config.org}</span>
        <span className="pill">read-only</span>
        <div className="tabs">
          <button className={tab === "list" ? "tab active" : "tab"} onClick={() => setTab("list")}>List</button>
          <button className={tab === "graph" ? "tab active" : "tab"} onClick={() => { setTab("graph"); setSelectedId(null); }}>Graph</button>
        </div>
        <div className="spacer" />
        {snapshot.problemCounts.errors > 0 && <span className="pill err">{snapshot.problemCounts.errors} errors</span>}
        {snapshot.problemCounts.warnings > 0 && <span className="pill warn">{snapshot.problemCounts.warnings} warnings</span>}
        {snapshot.problemCounts.errors === 0 && <span className="pill ok">valid</span>}
        {snapshot.git.isRepo && <span className="pill">{snapshot.git.branch}</span>}
        <button className="tab" onClick={() => setTheme(theme === "light" ? "dark" : "light")} title="Toggle theme">
          {theme === "light" ? "☾" : "☀"}
        </button>
      </div>

      {tab === "graph" ? (
        <div className="body">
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
                <ObjectView id={selectedId} problems={snapshot.problems} />
              </>
            ) : (
              <div className="muted" style={{ padding: "12px 0" }}>Click a node or edge to inspect its governed definition.</div>
            )}
          </div>
        </div>
      ) : (
      <div className="body">
        <div className="sidebar">
          <div className="filters">
            <select value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
              <option value="">all domains</option>
              {snapshot.config.domains.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">all types</option>
              {schema.types.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <ul className="olist">
            {objects.map((o) => (
              <li key={o.id} className={o.id === selectedId ? "active" : ""} onClick={() => setSelectedId(o.id)}>
                <div className="olabel">{o.label}</div>
                <div className="oid">{o.id}</div>
                <div className="ometa">{o.type} · v{o.version} · {o.status}</div>
              </li>
            ))}
          </ul>
        </div>

        <div className="main">
          {selectedId ? (
            <ObjectView id={selectedId} problems={snapshot.problems} />
          ) : (
            <div className="empty">Select an object to view. This UI is read-only — author on the terminal with <code>registry</code>.</div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
