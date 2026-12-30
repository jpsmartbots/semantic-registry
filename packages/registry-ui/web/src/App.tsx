import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { ObjectView } from "./ObjectView";
import { GraphView } from "./GraphView";
import { NewObjectModal } from "./NewObjectModal";
import { ProposeDialog } from "./ProposeDialog";
import { AttemptSwitcher } from "./AttemptSwitcher";
import { CatalogTree, domainKey, typeKey } from "./CatalogTree";
import { Home, type HomeFilters } from "./Home";
import { Logo } from "./Logo";
import { Icon, StatusPill, TypeIcon } from "./ui";
import type { ObjectStatus, ObjectSummary, RegistrySnapshot, Schema } from "./types";

function initials(org: string): string {
  return org.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "•";
}

/** Top-bar search: jump to any object by label or id. */
function GlobalSearch(props: { objects: ObjectSummary[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    const onDoc = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDoc);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDoc);
    };
  }, []);

  const needle = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (!needle) return [];
    const scored = props.objects
      .map((o) => {
        const l = o.label.toLowerCase();
        const i = o.id.toLowerCase();
        const score = l === needle || i === needle ? 0 : l.startsWith(needle) ? 1 : l.includes(needle) ? 2 : i.includes(needle) ? 3 : o.owner.toLowerCase().includes(needle) ? 4 : -1;
        return { o, score };
      })
      .filter((r) => r.score >= 0)
      .sort((a, b) => a.score - b.score || a.o.label.localeCompare(b.o.label));
    return scored.slice(0, 8).map((r) => r.o);
  }, [props.objects, needle]);

  const pick = (id: string) => {
    props.onPick(id);
    setOpen(false);
    setQ("");
    input.current?.blur();
  };

  return (
    <div className="gsearch" ref={box}>
      <Icon.search size={15} />
      <input
        ref={input}
        value={q}
        placeholder="Search objects by name or id"
        aria-label="Search the registry"
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setCursor(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
          else if (e.key === "Enter" && results[cursor]) pick(results[cursor]!.id);
          else if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
        }}
      />
      <kbd>/</kbd>
      {open && needle && (
        <div className="gsearch-menu">
          {results.length === 0 && <div className="gsearch-empty">No objects match “{q}”.</div>}
          {results.map((o, i) => (
            <button key={o.id} className={i === cursor ? "gsearch-item on" : "gsearch-item"} onMouseEnter={() => setCursor(i)} onClick={() => pick(o.id)}>
              <TypeIcon type={o.type} size={15} />
              <span className="gsearch-l">{o.label}</span>
              <code>{o.id}</code>
              <span className="spacer" />
              <span className="muted small">{o.domain}</span>
              <StatusPill status={o.status} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function App() {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [snapshot, setSnapshot] = useState<RegistrySnapshot | null>(null);
  const [changes, setChanges] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"list" | "graph">("list");
  const [homeFilters, setHomeFilters] = useState<HomeFilters>({ domain: "", type: "", status: "" });
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const [treeOpen, setTreeOpen] = useState(true);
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

  // First load: open every domain; open the type folders too when the registry is small.
  useEffect(() => {
    if (!snapshot || expanded) return;
    const keys = new Set<string>();
    const small = snapshot.objects.length <= 24;
    for (const d of new Set([...snapshot.config.domains, ...snapshot.objects.map((o) => o.domain)])) keys.add(domainKey(d));
    if (small) for (const o of snapshot.objects) keys.add(typeKey(o.domain, o.type));
    setExpanded(keys);
  }, [snapshot, expanded]);

  const entityIds = useMemo(
    () => (snapshot?.objects.filter((o) => o.type === "entity").map((o) => o.id) ?? []),
    [snapshot],
  );

  if (!schema || !snapshot) return <div className="boot"><Logo size={36} /><span>Loading registry…</span></div>;
  const readOnly = snapshot.readOnly;
  const editable = !readOnly;
  const { errors: errs, warnings: warns } = snapshot.problemCounts;
  const org = snapshot.config.org;

  const reveal = (id: string) => {
    const o = snapshot.objects.find((x) => x.id === id);
    if (!o) return;
    setExpanded((s) => new Set([...(s ?? []), domainKey(o.domain), typeKey(o.domain, o.type)]));
  };
  /** Open an object in the catalog, expanding the tree down to it. */
  const openInCatalog = (id: string) => {
    setTab("list");
    setSelectedId(id);
    reveal(id);
  };
  const goHome = () => { setTab("list"); setSelectedId(null); };

  const toggleCheck = (id: string) =>
    setChecked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  async function bulkStatus(status: ObjectStatus) {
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

  const viewer = (id: string, inGraph: boolean) => (
    <ObjectView
      id={id}
      problems={snapshot.problems}
      editable={editable}
      statuses={schema.statuses}
      entityIds={entityIds}
      objects={snapshot.objects}
      org={org}
      onNavigate={inGraph ? setSelectedId : openInCatalog}
      onHome={goHome}
      onSaved={refresh}
      onDeleted={() => { setSelectedId(null); refresh(); }}
    />
  );

  return (
    <div className="app">
      <nav className="rail" aria-label="Primary">
        <button className="rail-logo" title="Context Registry — home" onClick={goHome}><Logo size={30} /></button>
        <button className={tab === "list" ? "navbtn active" : "navbtn"} onClick={() => setTab("list")}>
          <Icon.catalog size={19} /><span>Catalog</span>
        </button>
        <button className={tab === "graph" ? "navbtn active" : "navbtn"} onClick={() => { setTab("graph"); setSelectedId(null); }}>
          <Icon.graph size={19} /><span>Graph</span>
        </button>
        <div className="spacer" />
        <button className="navbtn quiet" title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"} onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
          {theme === "light" ? <Icon.moon size={17} /> : <Icon.sun size={17} />}
        </button>
        <div className="avatar" title={org}>{initials(org)}</div>
      </nav>

      <div className="frame">
        <header className="topbar">
          <button className="brand" onClick={goHome} title="Catalog home">Context Registry</button>
          <span className="topsep" />
          <span className="orgname" title="Organisation">{org}</span>
          <AttemptSwitcher
            current={snapshot.git.isRepo ? snapshot.git.branch : null}
            editable={editable}
            onSwitched={() => { setSelectedId(null); setChecked(new Set()); refresh(); }}
          />
          <GlobalSearch objects={snapshot.objects} onPick={openInCatalog} />
          <span className={errs ? "health bad" : warns ? "health warn" : "health ok"}
                title={`${errs} validation error${errs === 1 ? "" : "s"} · ${warns} warning${warns === 1 ? "" : "s"}`}>
            <span className="pilldot" />
            {errs ? `${errs} error${errs === 1 ? "" : "s"}` : warns ? `Valid · ${warns} warning${warns === 1 ? "" : "s"}` : "Valid"}
          </span>
          {editable ? (
            <>
              <button className="btn" title={changes.length ? `${changes.length} pending change${changes.length === 1 ? "" : "s"}` : "No pending changes"} onClick={() => setShowPropose(true)}>
                <Icon.branch size={14} /> Propose changes
                {changes.length > 0 && <span className="badge">{changes.length}</span>}
              </button>
              <button className="btn primary" onClick={() => setShowNew(true)}><Icon.plus size={14} /> New object</button>
            </>
          ) : <span className="readonly-tag">Read-only</span>}
        </header>

        {tab === "graph" ? (
          <main className="content graphpage">
            <GraphView onSelect={setSelectedId} selectedId={selectedId} />
            {selectedId && (
              <aside className="inspector">
                <div className="inspector-h">
                  <span>Inspector</span>
                  <span className="spacer" />
                  <button className="btn sm ghost" onClick={() => openInCatalog(selectedId)}><Icon.open size={13} /> Open in catalog</button>
                  <button className="iconbtn" title="Close" onClick={() => setSelectedId(null)}><Icon.close size={14} /></button>
                </div>
                {viewer(selectedId, true)}
              </aside>
            )}
          </main>
        ) : (
          <main className="content catalog">
            {treeOpen ? (
              <CatalogTree
                objects={snapshot.objects}
                domains={snapshot.config.domains}
                types={schema.types}
                selectedId={selectedId}
                filter={search}
                onFilter={setSearch}
                expanded={expanded ?? new Set()}
                onToggle={(k) => setExpanded((s) => {
                  const n = new Set(s ?? []);
                  n.has(k) ? n.delete(k) : n.add(k);
                  return n;
                })}
                onExpandAll={(keys) => setExpanded(new Set(keys))}
                onSelect={setSelectedId}
                onCollapse={() => setTreeOpen(false)}
              />
            ) : (
              <div className="tree-collapsed">
                <button className="iconbtn" title="Show catalog tree" onClick={() => setTreeOpen(true)}><Icon.panel size={15} /></button>
              </div>
            )}

            <section className="pane">
              {selectedId ? viewer(selectedId, false) : (
                <Home
                  snapshot={snapshot}
                  schema={schema}
                  editable={editable}
                  filters={homeFilters}
                  onFilters={setHomeFilters}
                  checked={checked}
                  onToggleCheck={toggleCheck}
                  onSetChecked={(ids) => setChecked(new Set(ids))}
                  onBulkStatus={bulkStatus}
                  onBulkDelete={bulkDelete}
                  onSelect={openInCatalog}
                  onNew={() => setShowNew(true)}
                />
              )}
            </section>
          </main>
        )}
      </div>

      {showNew && (
        <NewObjectModal
          schema={schema}
          domains={snapshot.config.domains}
          onClose={() => setShowNew(false)}
          onCreated={(id) => {
            setShowNew(false);
            setTab("list");
            setSelectedId(id);
            const prefix = id.split(".")[0];
            const type = Object.keys(schema.idPrefixes).find((t) => schema.idPrefixes[t] === prefix);
            if (type) setExpanded((s) => new Set([...(s ?? []), ...snapshot.config.domains.flatMap((d) => [domainKey(d), typeKey(d, type)])]));
            refresh();
          }}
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
