import { Icon, StatusPill, TypeIcon, typeMeta } from "./ui";
import type { ObjectStatus, RegistrySnapshot, Schema } from "./types";

export interface HomeFilters {
  domain: string;
  type: string;
  status: string;
}

const STATUS_NOTE: Record<string, string> = {
  approved: "Governed and safe for agents to rely on",
  draft: "Proposed, awaiting steward review",
  deprecated: "Retired, kept for history",
};

/** Catalog landing page: summary tiles plus a filterable table of every object. */
export function Home(props: {
  snapshot: RegistrySnapshot;
  schema: Schema;
  editable: boolean;
  filters: HomeFilters;
  onFilters: (f: HomeFilters) => void;
  checked: Set<string>;
  onToggleCheck: (id: string) => void;
  onSetChecked: (ids: string[]) => void;
  onBulkStatus: (status: ObjectStatus) => void;
  onBulkDelete: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  const { snapshot, schema, filters, editable } = props;
  const all = snapshot.objects;
  const total = all.length;
  const count = (f: (o: (typeof all)[number]) => boolean) => all.filter(f).length;
  const types = [...schema.types, ...[...new Set(all.map((o) => o.type))].filter((t) => !schema.types.includes(t))]
    .map((t) => ({ type: t, n: count((o) => o.type === t) }))
    .filter((t) => t.n > 0);
  const domains = [...snapshot.config.domains, ...[...new Set(all.map((o) => o.domain))].filter((d) => !snapshot.config.domains.includes(d))];
  const approved = count((o) => o.status === "approved");
  const owners = new Set(all.map((o) => o.owner).filter(Boolean)).size;
  const { errors, warnings } = snapshot.problemCounts;

  const rows = all.filter(
    (o) =>
      (!filters.domain || o.domain === filters.domain) &&
      (!filters.type || o.type === filters.type) &&
      (!filters.status || o.status === filters.status),
  );
  const set = (patch: Partial<HomeFilters>) => props.onFilters({ ...filters, ...patch });
  const toggle = (k: keyof HomeFilters, v: string) => set({ [k]: filters[k] === v ? "" : v });
  const filtered = !!(filters.domain || filters.type || filters.status);
  const allChecked = rows.length > 0 && rows.every((o) => props.checked.has(o.id));
  const nChecked = props.checked.size;

  return (
    <div className="home">
      <div className="home-h">
        <div>
          <h1>{snapshot.config.org} <span className="muted">semantic catalog</span></h1>
          <p className="muted">Governed business meaning: entities, terms, metrics and rules that people and agents share.</p>
        </div>
      </div>

      <div className="kpis">
        <div className="kpi"><div className="kpi-n">{total}</div><div className="kpi-l">Objects</div></div>
        <div className="kpi"><div className="kpi-n">{total ? Math.round((approved / total) * 100) : 0}%</div><div className="kpi-l">Approved</div></div>
        <div className="kpi"><div className="kpi-n">{domains.length}</div><div className="kpi-l">Domains</div></div>
        <div className="kpi"><div className="kpi-n">{owners}</div><div className="kpi-l">Owners</div></div>
        <div className={errors ? "kpi bad" : "kpi"}>
          <div className="kpi-n">{errors ? errors : <span className="okmark"><Icon.check size={20} /></span>}</div>
          <div className="kpi-l">{errors ? `Validation error${errors === 1 ? "" : "s"}` : "Valid"}{warnings ? ` · ${warnings} warning${warnings === 1 ? "" : "s"}` : ""}</div>
        </div>
      </div>

      <div className="home-grid">
        <section className="card">
          <div className="card-h">Objects by type</div>
          <div className="typetiles">
            {types.map((t) => {
              const m = typeMeta(t.type);
              return (
                <button key={t.type} className={filters.type === t.type ? "typetile active" : "typetile"} onClick={() => toggle("type", t.type)}>
                  <TypeIcon type={t.type} boxed size={17} />
                  <span className="typetile-t"><span className="typetile-n">{t.n}</span><span className="typetile-l">{m.plural}</span></span>
                </button>
              );
            })}
            {types.length === 0 && <div className="emptyline">No objects yet.</div>}
          </div>
        </section>

        <section className="card">
          <div className="card-h">By status</div>
          <div className="statusbar" aria-hidden="true">
            {schema.statuses.map((s) => {
              const n = count((o) => o.status === s);
              return n ? <span key={s} className={`seg-${s}`} style={{ flexGrow: n }} /> : null;
            })}
          </div>
          <div className="statusrows">
            {schema.statuses.map((s) => {
              const n = count((o) => o.status === s);
              return (
                <button key={s} className={filters.status === s ? "statusrow active" : "statusrow"} onClick={() => toggle("status", s)}>
                  <StatusPill status={s} />
                  <span className="statusrow-note">{STATUS_NOTE[s] ?? ""}</span>
                  <span className="statusrow-n">{n}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="card">
          <div className="card-h">Domains</div>
          <div className="domainrows">
            {domains.map((d) => {
              const n = count((o) => o.domain === d);
              const a = count((o) => o.domain === d && o.status === "approved");
              return (
                <button key={d} className={filters.domain === d ? "domainrow active" : "domainrow"} onClick={() => toggle("domain", d)}>
                  <span className="tico dom"><Icon.domain size={16} /></span>
                  <span className="domainrow-t"><span className="domainrow-l">{d}</span><span className="muted small">{n} object{n === 1 ? "" : "s"} · {a} approved</span></span>
                  <span className="minibar"><span style={{ width: `${n ? (a / n) * 100 : 0}%` }} /></span>
                </button>
              );
            })}
            {domains.length === 0 && <div className="emptyline">No domains declared.</div>}
          </div>
        </section>
      </div>

      <section className="card tablecard">
        <div className="tablebar">
          <div className="card-h">{filtered ? "Filtered objects" : "All objects"} <span className="count">{rows.length}</span></div>
          <span className="spacer" />
          <select value={filters.domain} aria-label="Domain" onChange={(e) => set({ domain: e.target.value })}>
            <option value="">All domains</option>
            {domains.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
          <select value={filters.type} aria-label="Type" onChange={(e) => set({ type: e.target.value })}>
            <option value="">All types</option>
            {schema.types.map((t) => <option key={t} value={t}>{typeMeta(t).label}</option>)}
          </select>
          <select value={filters.status} aria-label="Status" onChange={(e) => set({ status: e.target.value })}>
            <option value="">All statuses</option>
            {schema.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {filtered && <button className="btn sm ghost" onClick={() => props.onFilters({ domain: "", type: "", status: "" })}>Clear</button>}
        </div>

        {editable && nChecked > 0 && (
          <div className="bulkbar">
            <strong>{nChecked} selected</strong>
            <button className="btn sm" onClick={() => props.onBulkStatus("approved")}>Approve</button>
            <button className="btn sm" onClick={() => props.onBulkStatus("draft")}>Set draft</button>
            <button className="btn sm" onClick={() => props.onBulkStatus("deprecated")}>Deprecate</button>
            <button className="btn sm danger" onClick={props.onBulkDelete}>Delete</button>
            <span className="spacer" />
            <button className="btn sm ghost" onClick={() => props.onSetChecked([])}>Clear selection</button>
          </div>
        )}

        <div className="tablewrap flush">
          <table className="dtable rows">
            <thead>
              <tr>
                {editable && (
                  <th className="ckcol">
                    <input type="checkbox" aria-label={`Select all ${rows.length}`} title={`Select all (${rows.length})`} checked={allChecked}
                           onChange={() => props.onSetChecked(allChecked ? [] : rows.map((o) => o.id))} />
                  </th>
                )}
                <th>Name</th><th className="c-type">Type</th><th className="c-domain">Domain</th><th className="c-status">Status</th><th className="c-owner">Owner</th><th className="c-version">Version</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} className={props.checked.has(o.id) ? "checked" : ""} onClick={() => props.onSelect(o.id)}>
                  {editable && (
                    <td className="ckcol" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Select ${o.id}`} checked={props.checked.has(o.id)} onChange={() => props.onToggleCheck(o.id)} />
                    </td>
                  )}
                  <td>
                    <div className="namecell">
                      <TypeIcon type={o.type} size={15} />
                      <span className="namecell-l">{o.label}</span>
                      <code className="namecell-id">{o.id}</code>
                    </div>
                  </td>
                  <td className="nowrap">{typeMeta(o.type).label}</td>
                  <td className="nowrap">{o.domain}</td>
                  <td><StatusPill status={o.status} /></td>
                  <td>{o.owner || <span className="muted">Unassigned</span>}</td>
                  <td><code>v{o.version}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="tableempty">
              {total === 0 ? "This registry has no objects yet." : "No objects match these filters."}
              {editable && total === 0 && <button className="btn primary sm" onClick={props.onNew}><Icon.plus size={13} /> New object</button>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
