import { useEffect, useState } from "react";
import { api } from "./api";
import { colorForKind } from "./layers";
import { CopyButton, Icon, StatusPill, TypeChip, TypeIcon, typeMeta } from "./ui";
import { toYaml } from "./yaml";
import type { ContextObject, ObjectStatus, ObjectSummary, Problem, Relation, ValueEntry } from "./types";

const TABS = ["Overview", "Lineage", "Sources", "Provenance", "YAML"] as const;
type Tab = (typeof TABS)[number];
const CARDINALITIES = ["one_to_one", "one_to_many", "many_to_one", "many_to_many"];

function Section(props: { title: string; hint?: string; count?: number; icon?: React.ReactNode; tone?: string; children: React.ReactNode }) {
  return (
    <section className={props.tone ? `section ${props.tone}` : "section"}>
      <h3 className="section-h">
        {props.icon}
        <span>{props.title}</span>
        {props.count !== undefined && <span className="count">{props.count}</span>}
        {props.hint && <span className="section-hint">{props.hint}</span>}
      </h3>
      {props.children}
    </section>
  );
}

function Prop(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="prop">
      <div className="prop-k" title={props.hint}>{props.label}</div>
      <div className="prop-v">{props.children}</div>
    </div>
  );
}

const none = <span className="muted">None</span>;
const dash = <span className="muted">—</span>;

/** Editable chips (aliases, synonyms, platforms) — Enter/comma adds, × removes. */
function Chips(props: {
  items: string[];
  editable: boolean;
  placeholder?: string;
  mono?: boolean;
  onChange: (v: string[]) => void;
  onItemClick?: (v: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v && !props.items.includes(v)) props.onChange([...props.items, v]);
    setDraft("");
  };
  if (!props.editable && !props.items.length) return none;
  return (
    <div className={props.editable ? "chips editable" : "chips"}>
      {props.items.map((t, i) => (
        <span className={props.mono ? "chip mono" : "chip"} key={i}>
          {props.onItemClick
            ? <button type="button" className="chiplink" onClick={() => props.onItemClick!(t)}>{t}</button>
            : t}
          {props.editable && (
            <button type="button" className="chipx" title="Remove" onClick={() => props.onChange(props.items.filter((_, j) => j !== i))}>
              <Icon.close size={10} />
            </button>
          )}
        </span>
      ))}
      {props.editable && (
        <input
          className="chipinput"
          value={draft}
          placeholder={props.placeholder ?? "Add…"}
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

/** Counter-examples: an explicit "not this" list, editable row by row. */
function ExcludesEditor(props: { items: string[]; editable: boolean; placeholder?: string; onChange: (v: string[]) => void }) {
  if (!props.editable) {
    if (!props.items.length) return none;
    return (
      <ul className="excludes">
        {props.items.map((c, i) => <li key={i}><span className="xmark"><Icon.ban size={14} /></span><span>{c}</span></li>)}
      </ul>
    );
  }
  const set = (i: number, v: string) => props.onChange(props.items.map((x, j) => (j === i ? v : x)));
  return (
    <div className="excludes edit">
      {props.items.map((c, i) => (
        <div className="exrow" key={i}>
          <span className="xmark"><Icon.ban size={14} /></span>
          <input value={c} placeholder={props.placeholder} onChange={(e) => set(i, e.target.value)} />
          <button type="button" className="iconbtn" title="Remove" onClick={() => props.onChange(props.items.filter((_, j) => j !== i))}><Icon.close size={12} /></button>
        </div>
      ))}
      <button type="button" className="addrow" onClick={() => props.onChange([...props.items, ""])}><Icon.plus size={12} /> Add exclusion</button>
    </div>
  );
}

function ValueSetEditor(props: { values: ValueEntry[]; editable: boolean; onChange: (v: ValueEntry[]) => void }) {
  const values = props.values;
  const set = (i: number, patch: Partial<ValueEntry>) => props.onChange(values.map((v, j) => (j === i ? { ...v, ...patch } : v)));
  return (
    <div className="vset">
      {values.length > 0 && (
        <div className="tablewrap">
          <table className="dtable">
            <thead><tr><th style={{ width: "24%" }}>Value</th><th style={{ width: "26%" }}>Label</th><th>Aliases</th>{props.editable && <th style={{ width: 36 }} />}</tr></thead>
            <tbody>
              {values.map((v, i) => (
                <tr key={i}>
                  <td>{props.editable ? <input className="mono" value={v.value} onChange={(e) => set(i, { value: e.target.value })} /> : <code>{v.value}</code>}</td>
                  <td>{props.editable ? <input value={v.label ?? ""} placeholder="Optional" onChange={(e) => set(i, { label: e.target.value || undefined })} /> : (v.label || dash)}</td>
                  <td><Chips items={v.aliases ?? []} editable={props.editable} placeholder="Alias…" onChange={(a) => set(i, { aliases: a })} /></td>
                  {props.editable && <td><button type="button" className="iconbtn" title="Remove value" onClick={() => props.onChange(values.filter((_, j) => j !== i))}><Icon.close size={12} /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {props.editable && (
        <button type="button" className="addrow" onClick={() => props.onChange([...values, { value: "", aliases: [] }])}><Icon.plus size={12} /> Add value</button>
      )}
    </div>
  );
}

/** Clickable reference to another registry object. */
function ObjChip(props: { id: string; byId: Map<string, ObjectSummary>; onNavigate?: (id: string) => void }) {
  const o = props.byId.get(props.id);
  const body = (
    <>
      {o ? <TypeIcon type={o.type} size={14} /> : <span className="typeico muted"><Icon.generic size={14} /></span>}
      <span className="objchip-l">{o?.label ?? props.id}</span>
      <span className="objchip-id">{props.id}</span>
    </>
  );
  if (!o || !props.onNavigate) return <span className="objchip static" title={o ? props.id : `${props.id} (not in this registry)`}>{body}</span>;
  return <button type="button" className="objchip" title={`Open ${props.id}`} onClick={() => props.onNavigate!(props.id)}>{body}</button>;
}

function RelationEditor(props: { relation: Relation; editable: boolean; entityIds: string[]; onChange: (r: Relation) => void }) {
  const r = props.relation;
  const set = (patch: Partial<Relation>) => props.onChange({ ...r, ...patch });
  const idSelect = (val: string, on: (v: string) => void) =>
    props.editable ? (
      <select value={val} onChange={(e) => on(e.target.value)}>
        <option value="">(choose entity)</option>
        {val && !props.entityIds.includes(val) && <option value={val}>{val}</option>}
        {props.entityIds.map((id) => <option key={id} value={id}>{id}</option>)}
      </select>
    ) : <code>{val || "—"}</code>;
  return (
    <div className="props grid">
      <Prop label="Subject">{idSelect(r.subject, (v) => set({ subject: v }))}</Prop>
      <Prop label="Object">{idSelect(r.object, (v) => set({ object: v }))}</Prop>
      <Prop label="Cardinality">
        {props.editable ? (
          <select value={r.cardinality} onChange={(e) => set({ cardinality: e.target.value })}>
            {CARDINALITIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        ) : <code>{r.cardinality}</code>}
      </Prop>
      <Prop label="Inverse label">
        {props.editable ? <input value={r.inverse_label ?? ""} placeholder="Optional" onChange={(e) => set({ inverse_label: e.target.value || undefined })} /> : (r.inverse_label || dash)}
      </Prop>
      <Prop label="Directed">
        {props.editable
          ? <label className="check"><input type="checkbox" checked={!!r.directed} onChange={(e) => set({ directed: e.target.checked })} /> Direction matters</label>
          : (r.directed ? "Yes" : "No")}
      </Prop>
    </div>
  );
}

function CodeBlock(props: { code: string; lang?: string; title?: string }) {
  return (
    <div className="codeblock">
      <div className="codeblock-h">
        <span>{props.title ?? props.lang ?? "code"}</span>
        <CopyButton text={props.code} label="Copy" />
      </div>
      <pre><code>{props.code}</code></pre>
    </div>
  );
}

export function ObjectView(props: {
  id: string;
  problems: Problem[];
  editable: boolean;
  statuses: ObjectStatus[];
  entityIds: string[];
  /** Summaries of every object, for labelling lineage chips. */
  objects?: ObjectSummary[];
  org?: string;
  onNavigate?: (id: string) => void;
  onHome?: () => void;
  onSaved?: () => void;
  onDeleted?: (id: string) => void;
}) {
  const [obj, setObj] = useState<ContextObject | null>(null);
  const [draft, setDraft] = useState<ContextObject | null>(null);
  const [references, setReferences] = useState<string[]>([]);
  const [referencedBy, setReferencedBy] = useState<string[]>([]);
  const [file, setFile] = useState<string>("");
  const [tab, setTab] = useState<Tab>("Overview");
  const [saving, setSaving] = useState(false);
  const [saveProblems, setSaveProblems] = useState<Problem[] | null>(null);

  useEffect(() => {
    let live = true;
    setSaveProblems(null);
    api.object(props.id).then((r) => {
      if (!live) return;
      setObj(r.object);
      setDraft(r.object);
      setReferences(r.references ?? []);
      setReferencedBy(r.referencedBy ?? []);
      setFile(r.file);
    });
    return () => { live = false; };
  }, [props.id]);

  if (!draft || !obj || obj.id !== props.id) return <div className="empty">Loading…</div>;
  const editable = props.editable;
  const set = (patch: Partial<ContextObject>) => setDraft({ ...draft, ...patch });
  const dirty = JSON.stringify(draft) !== JSON.stringify(obj);
  const mine = props.problems.filter((p) => p.objectId === obj.id);
  const shownProblems = saveProblems ?? mine;
  const byId = new Map((props.objects ?? []).map((o) => [o.id, o]));
  const meta = typeMeta(obj.type);
  const synonyms = draft.synonyms ?? [];
  const counterExamples = draft.counter_examples ?? [];
  const declaredRefs = draft.references ?? [];
  const entities = draft.entities ?? [];
  const platforms = draft.target_platforms ?? [];
  const mappings = draft.source_mappings ?? [];
  const provenance = draft.provenance ?? [];
  const values = draft.values ?? [];
  const rel = draft.relation;
  const lineageCount = references.length + referencedBy.length;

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

  const tabCount: Partial<Record<Tab, number>> = {
    Lineage: lineageCount,
    Sources: mappings.length + (draft.binding ? 1 : 0),
    Provenance: provenance.length,
  };

  return (
    <div className="detail">
      <header className="dhead">
        <nav className="crumbs" aria-label="Breadcrumb">
          {props.onHome
            ? <button type="button" className="crumb link" onClick={props.onHome}>{props.org ?? "Registry"}</button>
            : <span className="crumb">{props.org ?? "Registry"}</span>}
          <Icon.chevron size={11} />
          <span className="crumb"><Icon.domain size={13} /> {obj.domain}</span>
          <Icon.chevron size={11} />
          <span className="crumb">{meta.plural}</span>
        </nav>

        <div className="dtitle">
          <TypeIcon type={obj.type} boxed size={20} />
          {editable ? (
            <input className="titleedit" aria-label="Label" value={draft.label} onChange={(e) => set({ label: e.target.value })} />
          ) : <h1>{obj.label}</h1>}
          {dirty && <span className="dirtytag">Unsaved changes</span>}
        </div>

        <div className="dmeta">
          <span className="idtag"><code>{obj.id}</code><CopyButton text={obj.id} title="Copy id" /></span>
          <TypeChip type={obj.type} />
          <StatusPill status={draft.status} />
          <span className="metaitem"><span className="k">Version</span> <code>v{draft.version}</code></span>
          <span className="metaitem"><span className="k">Owner</span> {draft.owner || <span className="muted">Unassigned</span>}</span>
          {draft.kind && (
            <span className="metaitem"><span className="k">Layer</span> <span className="dot" style={{ background: colorForKind(draft.kind) }} /> {draft.kind}</span>
          )}
        </div>

        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t} role="tab" aria-selected={t === tab} className={t === tab ? "tabbtn active" : "tabbtn"} onClick={() => setTab(t)}>
              {t}{tabCount[t] ? <span className="count">{tabCount[t]}</span> : null}
            </button>
          ))}
        </div>
      </header>

      <div className="dbody">
        {shownProblems.length > 0 && (
          <div className="problems">
            <div className="problems-h"><Icon.warn size={14} /> Validation</div>
            {shownProblems.map((p, i) => (
              <div className={`problem ${p.severity}`} key={i}><code>{p.code}</code> {p.message}</div>
            ))}
          </div>
        )}

        {tab === "Overview" && (
          <div className="overview">
            <div className="ov-main">
              <Section title="Definition">
                {editable
                  ? <textarea rows={5} value={draft.definition} onChange={(e) => set({ definition: e.target.value })} />
                  : <p className="definition">{draft.definition || none}</p>}
              </Section>

              <Section title="Excludes / not this" hint="Counter-examples that draw the boundary of the meaning" count={counterExamples.length} tone="excl">
                <ExcludesEditor items={counterExamples} editable={editable} placeholder="e.g. contractors are excluded" onChange={(v) => set({ counter_examples: v })} />
              </Section>

              <Section title="Synonyms" count={synonyms.length}>
                <Chips items={synonyms} editable={editable} placeholder="Add synonym…" onChange={(v) => set({ synonyms: v })} />
              </Section>

              {(values.length > 0 || editable) && (
                <Section title="Value set" hint="Allowed values and the aliases that resolve to them" count={values.length}>
                  <ValueSetEditor values={values} editable={editable} onChange={(v) => set({ values: v.length ? v : undefined })} />
                </Section>
              )}
            </div>

            <aside className="ov-side">
              <div className="card">
                <div className="card-h">Details</div>
                <div className="props">
                  <Prop label="Owner">
                    {editable ? <input value={draft.owner} placeholder="Unassigned" onChange={(e) => set({ owner: e.target.value })} /> : (draft.owner || <span className="muted">Unassigned</span>)}
                  </Prop>
                  <Prop label="Status">
                    {editable ? (
                      <select value={draft.status} onChange={(e) => set({ status: e.target.value as ObjectStatus })}>
                        {props.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    ) : <StatusPill status={draft.status} />}
                  </Prop>
                  <Prop label="Version">
                    {editable ? (
                      <div className="verbump">
                        <input className="mono" value={draft.version} onChange={(e) => set({ version: e.target.value })} />
                        <div className="seg">
                          <button type="button" onClick={() => set({ version: bump(draft.version, "patch") })} title="Bump patch">+patch</button>
                          <button type="button" onClick={() => set({ version: bump(draft.version, "minor") })} title="Bump minor">+minor</button>
                          <button type="button" onClick={() => set({ version: bump(draft.version, "major") })} title="Bump major (breaking)">+major</button>
                        </div>
                      </div>
                    ) : <code>{draft.version}</code>}
                  </Prop>
                  <Prop label="Effective date">
                    {editable ? <input value={draft.effective_date} onChange={(e) => set({ effective_date: e.target.value })} /> : draft.effective_date}
                  </Prop>
                  <Prop label="Kind" hint="Knowledge-graph layer">
                    {editable ? <input value={draft.kind ?? ""} placeholder="None" onChange={(e) => set({ kind: e.target.value || undefined })} /> : (draft.kind || dash)}
                  </Prop>
                  <Prop label="Target platforms">
                    <Chips items={platforms} editable={editable} placeholder="Add platform…" onChange={(v) => set({ target_platforms: v })} />
                  </Prop>
                  <Prop label="Domain"><span>{obj.domain}</span></Prop>
                  <Prop label="Type"><span>{meta.label}</span></Prop>
                  <Prop label="File"><code className="wrap">{file}</code></Prop>
                </div>
              </div>
            </aside>
          </div>
        )}

        {tab === "Lineage" && (
          <div className="stack">
            {obj.type === "relationship" && (
              <Section title="Relation" hint="Subject → object">
                <div className="relflow">
                  {rel?.subject ? <ObjChip id={rel.subject} byId={byId} onNavigate={props.onNavigate} /> : <span className="objchip static muted">No subject</span>}
                  <span className="relarrow">
                    <span className="relpred">{draft.label}</span>
                    <span className="relline" />
                    <span className="relcard">{(rel?.cardinality ?? "many_to_one").replace(/_/g, " ")}</span>
                  </span>
                  {rel?.object ? <ObjChip id={rel.object} byId={byId} onNavigate={props.onNavigate} /> : <span className="objchip static muted">No object</span>}
                </div>
                <RelationEditor
                  relation={rel ?? { subject: "", object: "", cardinality: "many_to_one" }}
                  editable={editable}
                  entityIds={props.entityIds}
                  onChange={(r) => set({ relation: r })}
                />
              </Section>
            )}

            <div className="lineage">
              <div className="lin-col">
                <div className="lin-h">Referenced by <span className="count">{referencedBy.length}</span></div>
                {referencedBy.length ? referencedBy.map((id) => <ObjChip key={id} id={id} byId={byId} onNavigate={props.onNavigate} />) : <div className="lin-empty">Nothing depends on this yet</div>}
              </div>
              <div className="lin-mid">
                <span className="lin-arrow"><Icon.arrow size={16} /></span>
                <div className="lin-self">
                  <TypeIcon type={obj.type} size={16} />
                  <div><div className="lin-self-l">{draft.label}</div><code>{obj.id}</code></div>
                </div>
                <span className="lin-arrow"><Icon.arrow size={16} /></span>
              </div>
              <div className="lin-col">
                <div className="lin-h">References <span className="count">{references.length}</span></div>
                {references.length ? references.map((id) => <ObjChip key={id} id={id} byId={byId} onNavigate={props.onNavigate} />) : <div className="lin-empty">No dependencies</div>}
              </div>
            </div>

            {(editable || declaredRefs.length > 0 || entities.length > 0) && (
              <div className="twocol">
                <Section title="Declared references" hint="Object ids this depends on">
                  <Chips items={declaredRefs} editable={editable} mono placeholder="e.g. entity.employee"
                         onChange={(v) => set({ references: v })}
                         onItemClick={props.onNavigate ? (v) => { if (byId.has(v)) props.onNavigate!(v); } : undefined} />
                </Section>
                <Section title="Entities" hint="Bare entity names">
                  <Chips items={entities} editable={editable} mono placeholder="e.g. employee" onChange={(v) => set({ entities: v })} />
                </Section>
              </div>
            )}
          </div>
        )}

        {tab === "Sources" && (
          <div className="stack">
            <Section title="Source mappings" hint="Where this meaning lives on each platform" count={mappings.length}>
              {mappings.length ? (
                <CodeBlock title="source_mappings" code={mappings.map((m) => `${m.platform}: ${m.ref}`).join("\n")} />
              ) : <div className="emptyline">No source mappings declared.</div>}
            </Section>
            <Section title="Binding" hint="Executable definition compiled to the target platform">
              {draft.binding ? (
                <>
                  {draft.binding.databricks?.measure?.expr && (
                    <CodeBlock title={`SQL · measure ${draft.binding.databricks.measure.name}`} code={draft.binding.databricks.measure.expr} />
                  )}
                  {draft.binding.databricks?.filter && <CodeBlock title="SQL · filter" code={draft.binding.databricks.filter} />}
                  <CodeBlock title="binding" code={toYaml(draft.binding)} />
                </>
              ) : <div className="emptyline">No binding on this object.</div>}
            </Section>
          </div>
        )}

        {tab === "Provenance" && (
          <div className="stack">
            {provenance.length ? provenance.map((p, i) => (
              <div className="prov" key={i}>
                <div className="prov-src"><Icon.file size={14} /> {p.source}</div>
                {p.ref && <div className="prov-ref"><span className="k">Ref</span> <code>{p.ref}</code><CopyButton text={p.ref} title="Copy ref" /></div>}
                {p.quote && <blockquote>{p.quote}</blockquote>}
              </div>
            )) : <div className="emptyline">No provenance recorded for this object.</div>}
          </div>
        )}

        {tab === "YAML" && (
          <div className="stack">
            <CodeBlock title={file || "yaml"} code={toYaml(draft)} />
            <div className="muted small">Preview of the object as it serializes to <code>{file}</code>{dirty ? " — includes unsaved edits." : "."}</div>
          </div>
        )}
      </div>

      {editable ? (
        <footer className={dirty ? "dfoot dirty" : "dfoot"}>
          <button className="btn primary" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
          <button className="btn" disabled={!dirty} onClick={() => setDraft(obj)}>Revert</button>
          <span className="muted small filepath" title={file}>{file}</span>
          <div className="spacer" />
          <button className="btn danger" onClick={del}>Delete</button>
        </footer>
      ) : (
        <footer className="dfoot muted small">Read-only · <code>{file}</code></footer>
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
