import { useState } from "react";
import { api } from "./api";
import { Icon, TypeIcon, typeMeta } from "./ui";
import type { ContextObject, Problem, Schema } from "./types";

function slugify(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export function NewObjectModal(props: {
  schema: Schema;
  domains: string[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [type, setType] = useState(props.schema.types[0] ?? "business_term");
  const [domain, setDomain] = useState(props.domains[0] ?? "");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [definition, setDefinition] = useState("");
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState(false);

  const prefix = props.schema.idPrefixes[type] ?? type;
  const slug = slugify(name);
  const id = slug ? `${prefix}.${slug}` : "";

  async function create() {
    if (!id || !domain) { setProblems([{ severity: "error", code: "input", message: "name and domain are required" }]); return; }
    const today = new Date().toISOString().slice(0, 10);
    const obj: ContextObject = {
      id, type, label: label || name, definition, domain, owner: "",
      version: "0.1.0", effective_date: today, status: "draft",
      synonyms: [], counter_examples: [], entities: [], references: [],
      target_platforms: [], source_mappings: [],
    };
    setBusy(true);
    const res = await api.createObject(obj);
    setBusy(false);
    if (res.ok) return props.onCreated(id);
    setProblems(res.body.problems ?? [{ severity: "error", code: "error", message: `create failed (${res.status})` }]);
  }

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <TypeIcon type={type} boxed size={18} />
          <div><h2>New object</h2><div className="muted small">Starts as a draft in your working tree.</div></div>
          <span className="spacer" />
          <button className="iconbtn" title="Close" onClick={props.onClose}><Icon.close size={14} /></button>
        </div>
        <div className="vrow">
          <label className="mfield">Type
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {props.schema.types.map((t) => <option key={t} value={t}>{typeMeta(t).label}</option>)}
            </select>
          </label>
          <label className="mfield">Domain
            <select value={domain} onChange={(e) => setDomain(e.target.value)}>
              {props.domains.length === 0 && <option value="">(no domains declared)</option>}
              {props.domains.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>
        <label className="mfield">Name (snake_case)
          <input value={name} placeholder="active_employee" onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="idpreview"><span className="k">Id</span> <code>{id || `${prefix}.…`}</code></div>
        <label className="mfield">Label
          <input value={label} placeholder="Active Employee" onChange={(e) => setLabel(e.target.value)} />
        </label>
        <label className="mfield">Definition
          <textarea rows={3} value={definition} onChange={(e) => setDefinition(e.target.value)} />
        </label>
        {problems.map((p, i) => <div className={`problem ${p.severity}`} key={i}>{p.code}: {p.message}</div>)}
        <div className="modal-foot">
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !id} onClick={create}>{busy ? "Creating…" : "Create draft"}</button>
        </div>
      </div>
    </div>
  );
}
