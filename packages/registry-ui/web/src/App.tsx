import { useEffect, useState } from "react";
import { api } from "./api";
import { ObjectEditor } from "./ObjectEditor";
import type { ContextObject, RegistrySnapshot, Schema } from "./types";

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyObject(schema: Schema, snapshot: RegistrySnapshot): ContextObject {
  const type = schema.types[0] ?? "business_term";
  return {
    id: "",
    type,
    label: "",
    definition: "",
    domain: snapshot.config.domains[0] ?? "",
    owner: "",
    version: "0.1.0",
    effective_date: today(),
    status: "draft",
    synonyms: [],
    counter_examples: [],
    entities: [],
    references: [],
    target_platforms: [],
    source_mappings: [],
  };
}

type Selection = { mode: "list" } | { mode: "new" } | { mode: "edit"; obj: ContextObject };

function CommitBar(props: { snapshot: RegistrySnapshot; onDone: () => void }) {
  const [message, setMessage] = useState("");
  const [branch, setBranch] = useState("");
  const [push, setPush] = useState(props.snapshot.git.hasRemote);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const dirty = props.snapshot.git.changedFiles.length;

  async function commit() {
    setBusy(true);
    setToast(null);
    try {
      const res = await api.commit(message, push, branch || undefined);
      setToast(res.committed ? res.output.join(" · ") : res.message ?? "nothing to commit");
      setMessage("");
      props.onDone();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!props.snapshot.git.isRepo) return null;
  return (
    <div className="commitbar">
      <span className="pill">{props.snapshot.git.branch} · {dirty} changed</span>
      <input type="text" placeholder="commit message" value={message} onChange={(e) => setMessage(e.target.value)} />
      <input type="text" className="branch" placeholder="branch (optional)" value={branch} onChange={(e) => setBranch(e.target.value)} />
      <label>
        <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} disabled={!props.snapshot.git.hasRemote} />
        push
      </label>
      <button className="btn" disabled={busy || !message.trim() || dirty === 0} onClick={commit}>
        {busy ? "…" : "Commit & push"}
      </button>
      {toast && <span className="toast">{toast}</span>}
    </div>
  );
}

export function App() {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [snapshot, setSnapshot] = useState<RegistrySnapshot | null>(null);
  const [sel, setSel] = useState<Selection>({ mode: "list" });
  const [domainFilter, setDomainFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  function reload() {
    api.registry().then(setSnapshot);
  }
  useEffect(() => {
    api.schema().then(setSchema);
    reload();
  }, []);

  if (!schema || !snapshot) return <div className="empty">Loading…</div>;

  const objects = snapshot.objects.filter(
    (o) => (!domainFilter || o.domain === domainFilter) && (!typeFilter || o.type === typeFilter),
  );
  const activeId = sel.mode === "edit" ? sel.obj.id : null;

  async function openObject(id: string) {
    const { object } = await api.object(id);
    setSel({ mode: "edit", obj: object });
  }

  return (
    <div className="app">
      <div className="topbar">
        <h1>Semantic Registry</h1>
        <span className="org">{snapshot.config.org}</span>
        <div className="spacer" />
        {snapshot.problemCounts.errors > 0 && <span className="pill err">{snapshot.problemCounts.errors} errors</span>}
        {snapshot.problemCounts.warnings > 0 && <span className="pill warn">{snapshot.problemCounts.warnings} warnings</span>}
        {snapshot.problemCounts.errors === 0 && <span className="pill ok">valid</span>}
        {snapshot.git.isRepo && <span className="pill">{snapshot.git.branch}</span>}
      </div>

      <div className="body">
        <div className="sidebar">
          <button className="newbtn" onClick={() => setSel({ mode: "new" })}>+ New object</button>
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
              <li key={o.id} className={o.id === activeId ? "active" : ""} onClick={() => openObject(o.id)}>
                <div className="olabel">{o.label}</div>
                <div className="oid">{o.id}</div>
                <div className="ometa">{o.type} · v{o.version} · {o.status}</div>
              </li>
            ))}
          </ul>
        </div>

        <div className="main">
          {sel.mode === "list" && <div className="empty">Select an object to edit, or create a new one.</div>}
          {sel.mode === "new" && (
            <ObjectEditor
              schema={schema}
              snapshot={snapshot}
              initial={emptyObject(schema, snapshot)}
              isNew
              onSaved={() => {
                reload();
              }}
            />
          )}
          {sel.mode === "edit" && (
            <ObjectEditor
              schema={schema}
              snapshot={snapshot}
              initial={sel.obj}
              isNew={false}
              onSaved={() => reload()}
            />
          )}
        </div>
      </div>

      <CommitBar snapshot={snapshot} onDone={reload} />
    </div>
  );
}
