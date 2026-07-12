import { useEffect, useState } from "react";
import { api } from "./api";
import type { ContextObject, Problem } from "./types";

function Field(props: { label: string; children: React.ReactNode }) {
  return (
    <div className="vfield">
      <div className="vlabel">{props.label}</div>
      <div className="vvalue">{props.children}</div>
    </div>
  );
}

function Chips({ items }: { items: string[] }) {
  if (!items.length) return <span className="muted">(none)</span>;
  return (
    <>
      {items.map((t, i) => (
        <span className="chip" key={i}>{t}</span>
      ))}
    </>
  );
}

export function ObjectView(props: { id: string; problems: Problem[] }) {
  const [obj, setObj] = useState<ContextObject | null>(null);
  const [references, setReferences] = useState<string[]>([]);
  const [referencedBy, setReferencedBy] = useState<string[]>([]);
  const [file, setFile] = useState<string>("");

  useEffect(() => {
    api.object(props.id).then((r) => {
      setObj(r.object);
      setReferences(r.references);
      setReferencedBy(r.referencedBy);
      setFile(r.file);
    });
  }, [props.id]);

  if (!obj) return <div className="empty">Loading…</div>;
  const dbx = obj.binding?.databricks;
  const mine = props.problems.filter((p) => p.objectId === obj.id);

  return (
    <div className="viewer">
      <div className="vhead">
        <div>
          <h2>{obj.label}</h2>
          <div className="oid">{obj.id}</div>
        </div>
        <div className="vmeta">
          {obj.type} · v{obj.version} · {obj.status}
        </div>
      </div>

      <Field label="Definition">{obj.definition}</Field>
      {obj.counter_examples.length > 0 && (
        <Field label="Counter-examples (what's excluded)">
          <ul className="vlist">
            {obj.counter_examples.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </Field>
      )}
      <div className="vrow">
        <Field label="Domain">{obj.domain}</Field>
        <Field label="Owner">{obj.owner || <span className="muted">(unassigned)</span>}</Field>
        <Field label="Effective date">{obj.effective_date}</Field>
      </div>
      {obj.synonyms.length > 0 && <Field label="Synonyms"><Chips items={obj.synonyms} /></Field>}
      {obj.target_platforms.length > 0 && <Field label="Target platforms"><Chips items={obj.target_platforms} /></Field>}

      {dbx && (
        <div className="panel">
          <h3>Databricks binding</h3>
          {obj.type === "metric_view" ? (
            <>
              <div className="affected">Source: <code>{dbx.source}</code>{dbx.joins?.length ? ` · ${dbx.joins.length} join(s)` : ""}</div>
              {(dbx.dimensions ?? []).length > 0 && (
                <div className="affected" style={{ marginTop: 8 }}>
                  Dimensions: {(dbx.dimensions ?? []).map((d) => d.display_name || d.name).join(", ")}
                </div>
              )}
              <div className="affected" style={{ marginTop: 8 }}>Measures are individual metric objects that reference this view.</div>
            </>
          ) : (
            <>
              {dbx.measure && (
                <div className="problem" style={{ color: "var(--text)" }}>
                  <strong>{dbx.measure.display_name || dbx.measure.name}</strong>{" "}
                  <span className="muted">= {dbx.measure.expr}</span>
                </div>
              )}
              {dbx.view && <div className="affected" style={{ marginTop: 8 }}>Part of view: <code>{dbx.view}</code></div>}
            </>
          )}
        </div>
      )}

      <div className="panel">
        <h3>Dependencies</h3>
        <div className="affected">References: {references.length ? references.join(", ") : <span className="muted">(none)</span>}</div>
        <div className="affected" style={{ marginTop: 6 }}>Referenced by: {referencedBy.length ? referencedBy.join(", ") : <span className="muted">(none)</span>}</div>
      </div>

      {mine.length > 0 && (
        <div className="panel">
          <h3>Validation</h3>
          {mine.map((p, i) => (
            <div className={`problem ${p.severity}`} key={i}>{p.code}: {p.message}</div>
          ))}
        </div>
      )}

      <div className="viewer-foot muted">
        Read-only. Source: <code>{file}</code> · edit on the terminal (<code>registry</code>), then reload.
      </div>
    </div>
  );
}
