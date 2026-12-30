import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ContextObject } from "@smartbots/registry-core";
import { normalize } from "./snapshot.js";
import type { ServeSnapshot } from "./snapshot.js";

/** Envelope stamped onto every tool result: which snapshot answered. */
export interface Envelope<T> {
  registry_version: string;
  org: string;
  served_at: string;
  scope: string[];
  result: T;
}

export interface ScopeOpts {
  agent_id?: string;
  domains?: string[];
}

/**
 * Resolve the allowed-domain scope for a call. Explicit `domains` wins; else an
 * `agent_contract` object (id `agent.<agent_id>` or the raw id) scopes to its own
 * domain plus the domains of everything it references; else the whole registry.
 */
export function resolveScope(snap: ServeSnapshot, opts: ScopeOpts): string[] {
  // Explicit domains are honored VERBATIM (strict): asking for an unknown domain
  // yields an empty scope, never a fall-through to the whole registry.
  if (opts.domains && opts.domains.length) return opts.domains;
  if (opts.agent_id) {
    const contract = snap.byId.get(opts.agent_id) ?? snap.byId.get(`agent.${opts.agent_id}`);
    if (contract && contract.type === "agent_contract") {
      const ds = new Set<string>([contract.domain]);
      for (const ref of snap.forward.get(contract.id) ?? []) {
        const o = snap.byId.get(ref);
        if (o) ds.add(o.domain);
      }
      return [...ds];
    }
  }
  // Default: every domain actually present in the snapshot (covers domains not
  // yet declared in registry.config.yaml).
  return [...new Set(snap.objects.map((o) => o.domain))].sort();
}

function inScope(o: ContextObject, scope: string[]): boolean {
  return scope.includes(o.domain);
}

export function envelope<T>(snap: ServeSnapshot, scope: string[], result: T): Envelope<T> {
  return {
    registry_version: snap.fingerprint,
    org: snap.org,
    served_at: new Date().toISOString(),
    scope,
    result,
  };
}

/** Append a retrieval miss to the feedback log — discovery input, never a write to meaning. */
export function logFeedback(snap: ServeSnapshot, entry: Record<string, unknown>): void {
  try {
    const file = join(snap.root, ".smartbots", "serve-feedback.jsonl");
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  } catch {
    /* feedback logging must never break serving */
  }
}

// ---------- resolution (the lexicon ladder) ----------

export interface Resolution {
  ids: string[];
  via: "id" | "lexicon" | "fuzzy" | "none";
}

/**
 * id -> exact lexicon -> fuzzy. Never guesses on ties.
 *
 * Fuzzy accepts a query that is part of a known name ("org_hier" -> "org hierarchy"),
 * or a known name that makes up nearly all of the query (a plural, "active employees").
 * It does NOT accept a longer phrase merely because it contains a known name:
 * "indirect member" is a different concept from "member", and answering with
 * "member" would be a guess. Those fall through to a miss with suggestions.
 */
const FUZZY_COVERAGE = 0.8;
export function resolveName(snap: ServeSnapshot, name: string, types?: string[]): Resolution {
  const typeOk = (id: string) => !types || types.includes(snap.byId.get(id)?.type ?? "");
  if (snap.byId.has(name) && typeOk(name)) return { ids: [name], via: "id" };

  const exact = (snap.lexicon.get(normalize(name)) ?? []).filter(typeOk);
  if (exact.length) return { ids: exact, via: "lexicon" };

  const q = normalize(name);
  if (!q) return { ids: [], via: "none" };
  const fuzzy: string[] = [];
  for (const [key, ids] of snap.lexicon) {
    if (key.includes(q) || (q.includes(key) && key.length >= q.length * FUZZY_COVERAGE)) {
      for (const id of ids) if (typeOk(id) && !fuzzy.includes(id)) fuzzy.push(id);
    }
  }
  return fuzzy.length ? { ids: fuzzy, via: "fuzzy" } : { ids: [], via: "none" };
}

// ---------- tool payload shapes ----------

function fullRecord(snap: ServeSnapshot, o: ContextObject) {
  return {
    id: o.id,
    type: o.type,
    label: o.label,
    definition: o.definition,
    domain: o.domain,
    kind: o.kind,
    status: o.status,
    version: o.version,
    owner: o.owner,
    synonyms: o.synonyms,
    counter_examples: o.counter_examples,
    values: o.values,
    relation: o.relation,
    binding: o.binding,
    source_mappings: o.source_mappings,
    provenance: (o as Record<string, unknown>).provenance,
    references: [...(snap.forward.get(o.id) ?? [])].sort(),
    referenced_by: [...(snap.reverse.get(o.id) ?? [])].sort(),
  };
}

function stub(o: ContextObject) {
  return { id: o.id, type: o.type, label: o.label, synonyms: o.synonyms };
}

// ---------- the tools ----------

export function manifest(snap: ServeSnapshot) {
  const counts: Record<string, number> = {};
  for (const o of snap.objects) counts[o.type] = (counts[o.type] ?? 0) + 1;
  return {
    org: snap.org,
    domains: snap.domains,
    registry_version: snap.fingerprint,
    loaded_at: snap.loadedAt,
    counts_by_type: counts,
    tools: ["bootstrap", "define", "resolve_value", "neighborhood", "metric", "search", "manifest"],
  };
}

export function bootstrap(snap: ServeSnapshot, opts: ScopeOpts & { hot_terms?: number }) {
  const scope = resolveScope(snap, opts);
  const scoped = snap.objects.filter((o) => inScope(o, scope));
  const ids = new Set(scoped.map((o) => o.id));

  const nodes = scoped
    .filter((o) => o.type === "entity")
    .map((o) => ({ id: o.id, label: o.label, kind: o.kind, domain: o.domain }));
  const edges = snap.relEdges.filter((e) => ids.has(e.id));

  const k = opts.hot_terms ?? 12;
  const statusWeight = (o: ContextObject) => (o.status === "approved" ? 2 : o.status === "draft" ? 1 : 0.5);
  const hot = scoped
    .filter((o) => o.type === "business_term")
    .sort(
      (a, b) =>
        (snap.refCount.get(b.id) ?? 0) * statusWeight(b) - (snap.refCount.get(a.id) ?? 0) * statusWeight(a) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, k)
    .map((o) => fullRecord(snap, o));

  return {
    scope,
    ontology: { nodes, edges },
    hot_terms: hot,
    index: scoped.map(stub),
    guidance:
      "Call define/metric with an id from the index for full governed detail; resolve_value to canonicalize raw values; neighborhood to expand the graph around an entity.",
  };
}

export function define(snap: ServeSnapshot, opts: ScopeOpts & { term: string }) {
  const scope = resolveScope(snap, opts);
  const res = resolveName(snap, opts.term);
  const ids = res.ids.filter((id) => inScope(snap.byId.get(id)!, scope));
  if (ids.length === 1) return { found: true, matched_via: res.via, object: fullRecord(snap, snap.byId.get(ids[0]!)!) };
  if (ids.length > 1) {
    return { found: false, ambiguous: true, candidates: ids.map((id) => stub(snap.byId.get(id)!)) };
  }
  logFeedback(snap, { tool: "define", term: opts.term, miss: true });
  const suggestions = search(snap, { ...opts, query: opts.term, limit: 5 }).results;
  return { found: false, ambiguous: false, suggestions };
}

export function resolveValue(snap: ServeSnapshot, opts: ScopeOpts & { field: string; value: string }) {
  const scope = resolveScope(snap, opts);
  const fieldRes = resolveName(snap, opts.field);
  const termIds = fieldRes.ids.filter(
    (id) => snap.valueIndex.has(id) && inScope(snap.byId.get(id)!, scope),
  );
  if (!termIds.length) {
    logFeedback(snap, { tool: "resolve_value", field: opts.field, value: opts.value, miss: "field" });
    return { resolved: false, reason: `no value set found for field '${opts.field}'` };
  }
  const q = normalize(opts.value);
  for (const termId of termIds) {
    const hit = snap.valueIndex.get(termId)!.get(q);
    if (hit) return { resolved: true, canonical: hit.canonical, matched_via: hit.via, term_id: termId };
  }
  logFeedback(snap, { tool: "resolve_value", field: opts.field, value: opts.value, miss: "value" });
  const candidates = termIds.flatMap((id) =>
    (snap.byId.get(id)!.values ?? []).map((v) => ({ term_id: id, value: v.value, aliases: v.aliases })),
  );
  return { resolved: false, reason: `'${opts.value}' not in the value set`, candidates };
}

export function neighborhood(
  snap: ServeSnapshot,
  opts: ScopeOpts & { entity: string; depth?: number; kinds?: string[] },
) {
  const scope = resolveScope(snap, opts);
  const res = resolveName(snap, opts.entity, ["entity"]);
  const centers = res.ids.filter((id) => inScope(snap.byId.get(id)!, scope));
  if (centers.length !== 1) {
    if (!centers.length) logFeedback(snap, { tool: "neighborhood", entity: opts.entity, miss: true });
    return centers.length
      ? { found: false, ambiguous: true, candidates: centers.map((id) => stub(snap.byId.get(id)!)) }
      : { found: false, ambiguous: false };
  }

  const depth = Math.max(1, Math.min(opts.depth ?? 1, 4));
  const edges = snap.relEdges.filter(
    (e) => (!opts.kinds || !opts.kinds.length || (e.kind && opts.kinds.includes(e.kind))),
  );
  const seen = new Set<string>(centers);
  let frontier = new Set<string>(centers);
  const usedEdges = new Set<string>();
  for (let d = 0; d < depth; d++) {
    const next = new Set<string>();
    for (const e of edges) {
      if (frontier.has(e.subject) || frontier.has(e.object)) {
        usedEdges.add(e.id);
        for (const n of [e.subject, e.object]) if (!seen.has(n)) next.add(n);
      }
    }
    for (const n of next) seen.add(n);
    frontier = next;
    if (!next.size) break;
  }

  const attached = [...(snap.reverse.get(centers[0]!) ?? [])]
    .map((id) => snap.byId.get(id)!)
    .filter((o) => o.type !== "relationship")
    .map(stub);

  return {
    found: true,
    center: centers[0],
    nodes: [...seen].map((id) => {
      const o = snap.byId.get(id);
      return o ? { id, label: o.label, kind: o.kind, domain: o.domain } : { id, label: id };
    }),
    edges: snap.relEdges.filter((e) => usedEdges.has(e.id)),
    attached,
  };
}

export function metric(snap: ServeSnapshot, opts: ScopeOpts & { metric: string }) {
  const scope = resolveScope(snap, opts);
  const res = resolveName(snap, opts.metric, ["metric", "metric_view"]);
  const ids = res.ids.filter((id) => inScope(snap.byId.get(id)!, scope));
  if (ids.length === 1) return { found: true, object: fullRecord(snap, snap.byId.get(ids[0]!)!) };
  if (ids.length > 1) return { found: false, ambiguous: true, candidates: ids.map((id) => stub(snap.byId.get(id)!)) };
  logFeedback(snap, { tool: "metric", metric: opts.metric, miss: true });
  return { found: false, ambiguous: false };
}

export function search(
  snap: ServeSnapshot,
  opts: ScopeOpts & { query: string; types?: string[]; limit?: number },
) {
  const scope = resolveScope(snap, opts);
  const q = normalize(opts.query);
  const terms = q.split(" ").filter(Boolean);
  const limit = Math.max(1, Math.min(opts.limit ?? 10, 50));

  const scored: { id: string; type: string; label: string; score: number; snippet: string }[] = [];
  for (const o of snap.objects) {
    if (!inScope(o, scope)) continue;
    if (opts.types && opts.types.length && !opts.types.includes(o.type)) continue;
    const label = normalize(o.label);
    const syns = o.synonyms.map(normalize);
    const def = normalize(o.definition ?? "");
    let score = 0;
    if (label === q) score += 100;
    else if (label.includes(q)) score += 60;
    if (syns.some((s) => s === q)) score += 80;
    else if (syns.some((s) => s.includes(q))) score += 50;
    if (normalize(o.id).includes(q)) score += 40;
    for (const t of terms) {
      if (label.includes(t)) score += 15;
      if (def.includes(t)) score += 5;
    }
    if (score <= 0) continue;
    score *= 1 + Math.min(snap.refCount.get(o.id) ?? 0, 5) * 0.1;
    scored.push({
      id: o.id,
      type: o.type,
      label: o.label,
      score: Math.round(score),
      snippet: (o.definition ?? "").slice(0, 160),
    });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  if (!scored.length) logFeedback(snap, { tool: "search", query: opts.query, miss: true });
  return { results: scored.slice(0, limit), total: scored.length };
}
