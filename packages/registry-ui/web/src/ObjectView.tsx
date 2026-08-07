import { useEffect, useState } from "react";
import { api } from "./api";
import type { ContextObject, ObjectStatus, Problem, Relation, ValueEntry } from "./types";

const TABS = ["Definition", "Value set", "Relations", "Metadata", "Source"] as const;
type Tab = (typeof TABS)[number];
const CARDINALITIES = ["one_to_one", "one_to_many", "many_to_one", "many_to_many"];

function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="vfield">
      <div className="vlabel">{props.label}{props.hint && <span className="muted"> — {props.hint}</span>}</div>
      <div className="vvalue">{props.children}</div>
    </div>
  );
}

/** Editable chips (aliases, synonyms, platforms) — Enter/comma adds, × removes. */
function Chips(props: { items: string[]; editable: boolean; placeholder?: string; onChange: (v: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v && !props.items.includes(v)) props.onChange([...props.items, v]);
    setDraft("");
  };
  if (!props.editable && !props.items.length) return <span className="muted">(none)</span>;
  return (
    <div className="chips">
      {props.items.map((t, i) => (
        <span className="chip" key={i}>
          {t}
          {props.editable && <button className="chipx" onClick={() => props.onChange(props.items.filter((_, j) => j !== i))}>×</button>}
        </span>
      ))}
      {props.editable && (
        <input
          className="chipinput"
          value={draft}
          placeholder={props.placeholder ?? "add…"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
          }}
          onBlur={add}
        />
      )}
    </div>
  );
}

/** Editable multi-line list (counter-examples). */
function ListEditor(props: { items: string[]; editable: boolean; placeholder?: string; onChange: (v: string[]) => void }) {
  if (!props.editable) {
    if (!props.items.length) return <span className="muted">(none)</span>;
    return <ul className="vlist">{props.items.map((c, i) => <li key={i}>{c}</li>)}</ul>;
  }
  const set = (i: number, v: string) => props.onChange(props.items.map((x, j) => (j === i ? v : x)));
  return (
    <div className="listedit">
      {props.items.map((c, i) => (
        <div className="listrow" key={i}>
          <input value={c} placeholder={props.placeholder} onChange={(e) => set(i, e.target.value)} />
          <button className="rowx" onClick={() => props.onChange(props.items.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <button className="addrow" onClick={() => props.onChange([...props.items, ""])}>+ add</button>
    </div>
  );
}

function ValueSetEditor(props: { values: ValueEntry[]; editable: boolean; onChange: (v: ValueEntry[]) => void }) {
  const values = props.values;
  const set = (i: number, patch: Partial<ValueEntry>) => props.onChange(values.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  if (!values.length && !props.editable) return <div className="muted">No value set on this object.</div>;
  return (
    <div className="vset">
      <table className="vtable">
        <thead><tr><th>Value</th><th>Label</th><th>Aliases</th>{props.editable && <th></th>}</tr></thead>
        <tbody>
          {values.map((v, i) => (
            <tr key={i}>
              <td>{props.editable ? <input value={v.value} onChange={(e) => set(i, { value: e.target.value })} /> : <code>{v.value}</code>}</td>
              <td>{props.editable ? <input value={v.label ?? ""} placeholder="(optional)" onChange={(e) => set(i, { label: e.target.value || undefined })} /> : (v.label || <span className="muted">—</span>)}</td>
              <td><Chips items={v.aliases ?? []} editable={props.editable} placeholder="alias…" onChange={(a) => set(i, { aliases: a })} /></td>
              {props.editable && <td><button className="rowx" onClick={() => props.onChange(values.filter((_, j) => j !== i))}>×</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {props.editable && (
        <button className="addrow" onClick={() => props.onChange([...values, { value: "", aliases: [] }])}>+ add value</button>
      )}
    </div>
  );
}

function RelationEditor(props: { relation: Relation; editable: boolean; entityIds: string[]; onChange: (r: Relation) => void }) {
  const r = props.relation;
  const set = (patch: Partial<Relation>) => props.onChange({ ...r, ...patch });
  const idSelect = (val: string, on: (v: string) => void) =>
    props.editable ? (
      <select value={val} onChange={(e) => on(e.target.value)}>
        <option value="">(choose entity)</option>
        {props.entityIds.map((id) => <option key={id} value={id}>{id}</option>)}
      </select>
    ) : <code>{val || "—"}</code>;
  return (
    <div className="reledit">
      <Field label="Subject">{idSelect(r.subject, (v) => set({ subject: v }))}</Field>
      <Field label="Object">{idSelect(r.object, (v) => set({ object: v }))}</Field>
      <Field label="Cardinality">
        {props.editable ? (
          <select value={r.cardinality} onChange={(e) => set({ cardinality: e.target.value })}>
            {CARDINALITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        ) : <code>{r.cardinality}</code>}
      </Field>
      <Field label="Directed">
        {props.editable ? <input type="checkbox" checked={!!r.directed} onChange={(e) => set({ directed: e.target.checked })} /> : String(!!r.directed)}
      </Field>
      <Field label="Inverse label">
        {props.editable ? <input value={r.inverse_label ?? ""} placeholder="(optional)" onChange={(e) => set({ inverse_label: e.target.value || undefined })} /> : (r.inverse_label || <span className="muted">—</span>)}
      </Field>
    </div>
  );
}

export function ObjectView(props: {
  id: string;
  problems: Problem[];
  editable: boolean;
  statuses: ObjectStatus[];
  entityIds: string[];
  onSaved?: () => void;
  onDeleted?: (id: string) => void;
}) {
  const [obj, setObj] = useState<ContextObject | null>(null);
  const [draft, setDraft] = useState<ContextObject | null>(null);
  const [references, setReferences] = useState<string[]>([]);
  const [referencedBy, setReferencedBy] = useState<string[]>([]);
  const [file, setFile] = useState<string>("");
  const [tab, setTab] = useState<Tab>("Definition");
  const [saving, setSaving] = useState(false);
  const [saveProblems, setSaveProblems] = useState<Problem[] | null>(null);

  useEffect(() => {
    setSaveProblems(null);
    api.object(props.id).then((r) => {
      setObj(r.object);
      setDraft(r.object);
      setReferences(r.references);
      setReferencedBy(r.referencedBy);
      setFile(r.file);
    });
  }, [props.id]);

  if (!draft || !obj) return <div className="empty">Loading…</div>;
  const editable = props.editable;
  const set = (patch: Partial<ContextObject>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(draft) !== JSON.stringify(obj);
  const mine = props.problems.filter((p) => p.objectId === obj.id);

  async function save() {
    if (!draft) return;
    setSaving(true);
    const res = await api.updateObject(draft.id, draft);
    setSaving(false);
    if (res.status === 422) { setSaveProblems(res.body.problems ?? []); return; }
    if (res.ok) {
      setObj(draft);
      setSaveProblems(res.body.problems ?? []);
      props.onSaved?.();
    }
  }
  async function del() {
    if (!confirm(`Delete ${obj!.id}? This removes its YAML file (stage a Propose to commit).`)) return;
    const res = await api.deleteObject(obj!.id);
    if (res.ok) props.onDeleted?.(obj!.id);
  }

  return (
    <div className="viewer">
      <div className="vhead">
        <div>
          {editable ? (
            <input className="titleedit" value={draft.label} onChange={(e) => set({ label: e.target.value })} />
          ) : <h2>{obj.label}</h2>}
          <div className="oid">{obj.id}</div>
        </div>
        <div className="vmeta">{obj.type} · v{draft.version} · {draft.status}</div>
      </div>

      <div className="subtabs">
        {TABS.map((t) => (
          <button key={t} className={t === tab ? "subtab active" : "subtab"} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === "Definition" && (
        <>
          <Field label="Definition">
            {editable ? <textarea rows={4} value={draft.definition} onChange={(e) => set({ definition: e.target.value })} /> : draft.definition}
          </Field>
          <Field label="Counter-examples" hint="what's excluded (load-bearing)">
            <ListEditor items={draft.counter_examples} editable={editable} placeholder="e.g. contractors are excluded" onChange={(v) => set({ counter_examples: v })} />
          </Field>
          <div className="vrow">
            <Field label="Owner">
              {editable ? <input value={draft.owner} placeholder="(unassigned)" onChange={(e) => set({ owner: e.target.value })} /> : (draft.owner || <span className="muted">(unassigned)</span>)}
            </Field>
            <Field label="Status">
              {editable ? (
                <select value={draft.status} onChange={(e) => set({ status: e.target.value as ObjectStatus })}>
                  {props.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              ) : draft.status}
            </Field>
            <Field label="Effective date">
              {editable ? <input value={draft.effective_date} onChange={(e) => set({ effective_date: e.target.value })} /> : draft.effective_date}
            </Field>
          </div>
          <Field label="Synonyms"><Chips items={draft.synonyms} editable={editable} onChange={(v) => set({ synonyms: v })} /></Field>
          <Field label="Target platforms"><Chips items={draft.target_platforms} editable={editable} onChange={(v) => set({ target_platforms: v })} /></Field>
        </>
      )}

      {tab === "Value set" && (
        <ValueSetEditor values={draft.values ?? []} editable={editable} onChange={(v) => set({ values: v.length ? v : undefined })} />
      )}

      {tab === "Relations" && (
        draft.type === "relationship" ? (
          <RelationEditor
            relation={draft.relation ?? { subject: "", object: "", cardinality: "many_to_one" }}
            editable={editable}
            entityIds={props.entityIds}
            onChange={(r) => set({ relation: r })}
          />
        ) : (
          <>
            <Field label="References" hint="object ids this depends on"><Chips items={draft.references} editable={editable} placeholder="e.g. entity.employee" onChange={(v) => set({ references: v })} /></Field>
            <Field label="Entities" hint="bare entity names"><Chips items={draft.entities} editable={editable} onChange={(v) => set({ entities: v })} /></Field>
            <div className="panel">
              <h3>Dependencies (resolved)</h3>
              <div className="affected">References: {references.length ? references.join(", ") : <span className="muted">(none)</span>}</div>
              <div className="affected" style={{ marginTop: 6 }}>Referenced by: {referencedBy.length ? referencedBy.join(", ") : <span className="muted">(none)</span>}</div>
            </div>
          </>
        )
      )}

      {tab === "Metadata" && (
        <>
          <div className="vrow">
            <Field label="Id">{obj.id}</Field>
            <Field label="Type">{obj.type}</Field>
            <Field label="Domain">{obj.domain}</Field>
          </div>
          <div className="vrow">
            <Field label="Version">
              {editable ? (
                <span className="verbump">
                  <input value={draft.version} onChange={(e) => set({ version: e.target.value })} />
                  <button className="mini" onClick={() => set({ version: bump(draft.version, "patch") })} title="patch">+patch</button>
                  <button className="mini" onClick={() => set({ version: bump(draft.version, "minor") })} title="minor">+minor</button>
                  <button className="mini" onClick={() => set({ version: bump(draft.version, "major") })} title="major (breaking)">+major</button>
                </span>
              ) : draft.version}
            </Field>
            <Field label="Kind" hint="KG layer">
              {editable ? <input value={draft.kind ?? ""} placeholder="(none)" onChange={(e) => set({ kind: e.target.value || undefined })} /> : (draft.kind || <span className="muted">—</span>)}
            </Field>
          </div>
          {draft.provenance && draft.provenance.length > 0 && (
            <Field label="Provenance">
              <ul className="vlist">{draft.provenance.map((p, i) => <li key={i}>{p.source}{p.ref ? ` (${p.ref})` : ""}</li>)}</ul>
            </Field>
          )}
        </>
      )}

      {tab === "Source" && (
        <>
          <div className="muted" style={{ marginBottom: 6 }}>Preview of the object that will be serialized to <code>{file}</code>.</div>
          <pre className="yaml">{JSON.stringify(draft, null, 2)}</pre>
        </>
      )}

      {(mine.length > 0 || (saveProblems && saveProblems.length > 0)) && (
        <div className="panel">
          <h3>Validation</h3>
          {(saveProblems ?? mine).map((p, i) => (
            <div className={`problem ${p.severity}`} key={i}>{p.code}: {p.message}</div>
          ))}
        </div>
      )}

      {editable ? (
        <div className="viewer-foot editbar">
          <button className="primary" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : dirty ? "Save" : "Saved"}</button>
          <button className="tab" disabled={!dirty} onClick={() => setDraft(obj)}>Revert</button>
          <div className="spacer" />
          <button className="danger" onClick={del}>Delete</button>
          <span className="muted" style={{ marginLeft: 8 }}>{file}</span>
        </div>
      ) : (
        <div className="viewer-foot muted">Read-only. Source: <code>{file}</code></div>
      )}
    </div>
  );
}

function bump(version: string, level: "major" | "minor" | "patch"): string {
  const [maj = 0, min = 0, pat = 0] = version.split(".").map((n) => parseInt(n, 10) || 0);
  if (level === "major") return `${maj + 1}.0.0`;
  if (level === "minor") return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}
