import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { ContextObject, RegistrySnapshot, Schema, ValidateResult } from "./types";

function bump(version: string, part: "major" | "minor" | "patch"): string {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!m) return version;
  let [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (part === "major") (major += 1), (minor = 0), (patch = 0);
  else if (part === "minor") (minor += 1), (patch = 0);
  else patch += 1;
  return `${major}.${minor}.${patch}`;
}

function ListInput(props: {
  label: string;
  emphasize?: boolean;
  hint?: string;
  values: string[];
  suggestions?: string[];
  onChange: (v: string[]) => void;
}) {
  const listId = useMemo(() => `dl-${Math.random().toString(36).slice(2)}`, []);
  return (
    <div className={`field listinput ${props.emphasize ? "emphasize" : ""}`}>
      <label>
        {props.label} {props.hint && <span className="hint">— {props.hint}</span>}
      </label>
      {props.suggestions && (
        <datalist id={listId}>
          {props.suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {props.values.map((v, i) => (
        <div className="item" key={i}>
          <input
            value={v}
            list={props.suggestions ? listId : undefined}
            onChange={(e) => {
              const next = [...props.values];
              next[i] = e.target.value;
              props.onChange(next);
            }}
          />
          <button className="rm" type="button" onClick={() => props.onChange(props.values.filter((_, j) => j !== i))}>
            ×
          </button>
        </div>
      ))}
      <button className="add" type="button" onClick={() => props.onChange([...props.values, ""])}>
        + add
      </button>
    </div>
  );
}

export function ObjectEditor(props: {
  schema: Schema;
  snapshot: RegistrySnapshot;
  initial: ContextObject;
  isNew: boolean;
  onSaved: () => void;
}) {
  const [obj, setObj] = useState<ContextObject>(props.initial);
  const [result, setResult] = useState<ValidateResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setObj(props.initial), [props.initial]);

  const set = <K extends keyof ContextObject>(k: K, v: ContextObject[K]) =>
    setObj((o) => {
      const next = { ...o, [k]: v };
      if (props.isNew && (k === "type" || k === "label")) {
        const prefix = props.schema.idPrefixes[next.type] ?? next.type;
        const slug = next.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
        next.id = slug ? `${prefix}.${slug}` : next.id;
      }
      return next;
    });

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api.validate(obj).then(setResult).catch(() => setResult(null));
    }, 400);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [obj]);

  const entitySuggestions = props.snapshot.objects
    .filter((o) => o.type === "entity")
    .map((o) => o.id.replace(/^entity\./, ""));
  const refSuggestions = props.snapshot.objects.map((o) => o.id);

  async function save() {
    setSaving(true);
    setToast(null);
    try {
      const res = await api.save(obj);
      if (res.ok) {
        setToast({ text: `Saved ${res.path}` });
        props.onSaved();
      } else {
        setToast({ text: `Invalid: ${res.issues?.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`, err: true });
      }
    } catch (e) {
      setToast({ text: (e as Error).message, err: true });
    } finally {
      setSaving(false);
    }
  }

  const hasErrors = (result?.problems ?? []).some((p) => p.severity === "error") || (result?.issues.length ?? 0) > 0;

  return (
    <div className="editor">
      <div className="row">
        <div className="field">
          <label>Type</label>
          <select value={obj.type} disabled={!props.isNew} onChange={(e) => set("type", e.target.value)}>
            {props.schema.types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>ID {props.isNew && <span className="hint">— derived</span>}</label>
          <input value={obj.id} readOnly />
        </div>
      </div>

      <div className="field">
        <label>Label</label>
        <input value={obj.label} onChange={(e) => set("label", e.target.value)} />
      </div>

      <div className="field emphasize">
        <label>Definition</label>
        <textarea value={obj.definition} onChange={(e) => set("definition", e.target.value)} />
      </div>

      <ListInput
        label="Counter-examples"
        emphasize
        hint="what is explicitly EXCLUDED (the load-bearing distinction)"
        values={obj.counter_examples}
        onChange={(v) => set("counter_examples", v)}
      />

      <ListInput label="Synonyms" values={obj.synonyms} onChange={(v) => set("synonyms", v)} />

      <div className="row">
        <div className="field">
          <label>Domain</label>
          <input value={obj.domain} list="domains-dl" onChange={(e) => set("domain", e.target.value)} />
          <datalist id="domains-dl">
            {props.snapshot.config.domains.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </div>
        <div className="field">
          <label>Owner</label>
          <input value={obj.owner} onChange={(e) => set("owner", e.target.value)} />
        </div>
      </div>

      <div className="row">
        <div className="field">
          <label>Version</label>
          <div className="version">
            <input value={obj.version} onChange={(e) => set("version", e.target.value)} />
            <button type="button" onClick={() => set("version", bump(obj.version, "major"))}>major</button>
            <button type="button" onClick={() => set("version", bump(obj.version, "minor"))}>minor</button>
            <button type="button" onClick={() => set("version", bump(obj.version, "patch"))}>patch</button>
          </div>
        </div>
        <div className="field">
          <label>Effective date</label>
          <input value={obj.effective_date} onChange={(e) => set("effective_date", e.target.value)} />
        </div>
        <div className="field">
          <label>Status</label>
          <select value={obj.status} onChange={(e) => set("status", e.target.value as ContextObject["status"])}>
            {props.schema.statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ListInput label="Entities" hint="referenced entity names" values={obj.entities} suggestions={entitySuggestions} onChange={(v) => set("entities", v)} />
      <ListInput label="References" hint="object ids this depends on" values={obj.references} suggestions={refSuggestions} onChange={(v) => set("references", v)} />

      <div className="field">
        <label>Target platforms</label>
        <div className="checks">
          {props.schema.platformSuggestions.map((p) => (
            <label key={p}>
              <input
                type="checkbox"
                checked={obj.target_platforms.includes(p)}
                onChange={(e) =>
                  set(
                    "target_platforms",
                    e.target.checked ? [...obj.target_platforms, p] : obj.target_platforms.filter((x) => x !== p),
                  )
                }
              />
              {p}
            </label>
          ))}
        </div>
      </div>

      {obj.binding?.databricks && (
        <div className="panel">
          <h3>Databricks binding (read-only)</h3>
          {obj.type === "metric_view" ? (
            <>
              <div className="affected">
                Source: <code>{obj.binding.databricks.source}</code>
                {obj.binding.databricks.joins?.length ? ` · ${obj.binding.databricks.joins.length} join(s)` : ""}
              </div>
              {(obj.binding.databricks.dimensions ?? []).length > 0 && (
                <div className="affected" style={{ marginTop: 8 }}>
                  Dimensions: {(obj.binding.databricks.dimensions ?? []).map((d) => d.display_name || d.name).join(", ")}
                </div>
              )}
              <div className="affected" style={{ marginTop: 8 }}>
                Measures are defined as individual metric objects that reference this view.
              </div>
            </>
          ) : (
            <>
              {obj.binding.databricks.measure && (
                <div className="problem" style={{ color: "var(--text)" }}>
                  <strong>{obj.binding.databricks.measure.display_name || obj.binding.databricks.measure.name}</strong>{" "}
                  <span style={{ color: "var(--muted)" }}>= {obj.binding.databricks.measure.expr}</span>
                </div>
              )}
              {obj.binding.databricks.view && (
                <div className="affected" style={{ marginTop: 8 }}>Part of view: <code>{obj.binding.databricks.view}</code></div>
              )}
            </>
          )}
          <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>Edit the binding in YAML for now; UI editing is on the roadmap.</div>
        </div>
      )}

      {result && (result.problems.length > 0 || result.issues.length > 0 || result.affectedObjects.length > 0) && (
        <div className="panel">
          <h3>Validation & blast radius</h3>
          {result.issues.map((i, n) => (
            <div className="problem error" key={`i${n}`}>
              {i.path.join(".")}: {i.message}
            </div>
          ))}
          {result.problems.map((p, n) => (
            <div className={`problem ${p.severity}`} key={`p${n}`}>
              {p.code}: {p.message}
            </div>
          ))}
          {result.affectedObjects.length > 0 && (
            <div className="affected">
              Affects: {result.affectedObjects.join(", ")}
              {result.affectedPlatforms.length > 0 && ` · platforms: ${result.affectedPlatforms.join(", ")}`}
            </div>
          )}
        </div>
      )}

      <div className="actions">
        <button className="btn" disabled={saving || hasErrors} onClick={save}>
          {saving ? "Saving…" : "Save"}
        </button>
        {hasErrors && <span className="toast err">Fix errors before saving</span>}
        {toast && <span className={`toast ${toast.err ? "err" : ""}`}>{toast.text}</span>}
      </div>
    </div>
  );
}
