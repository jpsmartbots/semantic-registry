import { createHash } from "node:crypto";
import { buildDependencyGraph, hashObject, loadRegistry } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";

/** A relationship edge in the served ontology graph. */
export interface RelEdge {
  id: string;
  label: string;
  subject: string;
  object: string;
  cardinality: string;
  directed: boolean;
  kind?: string;
}

/**
 * The in-memory, immutable index the server answers from. Built once per load
 * from the registry on disk; every tool call is a pure lookup against it —
 * deterministic, no LLM in the serving path.
 */
export interface ServeSnapshot {
  root: string;
  org: string;
  domains: string[];
  loadedAt: string;
  /** Stable fingerprint of the snapshot (ids + versions + content hashes). */
  fingerprint: string;
  objects: ContextObject[];
  byId: Map<string, ContextObject>;
  /** normalized name (id, slug, label, synonym) -> object ids that answer to it */
  lexicon: Map<string, string[]>;
  /** term id -> normalized value/label/alias -> { canonical, via } */
  valueIndex: Map<string, Map<string, { canonical: string; via: "value" | "label" | "alias" }>>;
  /** dependency edges (references/entities/bindings) */
  forward: Map<string, Set<string>>;
  reverse: Map<string, Set<string>>;
  /** relationship-object edges between entities (the ontology graph) */
  relEdges: RelEdge[];
  /** id -> how many objects depend on it (centrality for ranking) */
  refCount: Map<string, number>;
}

/** Normalize a name or value for matching: case/space/punctuation-insensitive. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function addLex(lexicon: Map<string, string[]>, key: string, id: string): void {
  const k = normalize(key);
  if (!k) return;
  const ids = lexicon.get(k) ?? [];
  if (!ids.includes(id)) ids.push(id);
  lexicon.set(k, ids);
}

/** Build the serve index from the registry at `root`. Throws on a broken registry. */
export function buildSnapshot(root: string): ServeSnapshot {
  const loaded = loadRegistry(root);
  const objects = loaded.objects;
  const byId = new Map(objects.map((o) => [o.id, o]));

  const lexicon = new Map<string, string[]>();
  const valueIndex = new Map<string, Map<string, { canonical: string; via: "value" | "label" | "alias" }>>();

  for (const o of objects) {
    addLex(lexicon, o.id, o.id);
    const slug = o.id.split(".").slice(1).join(".");
    addLex(lexicon, slug, o.id);
    addLex(lexicon, o.label, o.id);
    for (const s of o.synonyms) addLex(lexicon, s, o.id);

    if (o.values && o.values.length) {
      const vmap = new Map<string, { canonical: string; via: "value" | "label" | "alias" }>();
      for (const v of o.values) {
        vmap.set(normalize(v.value), { canonical: v.value, via: "value" });
        if (v.label) vmap.set(normalize(v.label), { canonical: v.value, via: "label" });
        for (const a of v.aliases ?? []) vmap.set(normalize(a), { canonical: v.value, via: "alias" });
      }
      valueIndex.set(o.id, vmap);
    }
  }

  const graph = buildDependencyGraph(objects);
  const refCount = new Map<string, number>();
  for (const [id, deps] of graph.reverse) refCount.set(id, deps.size);

  const relEdges: RelEdge[] = objects
    .filter((o) => o.type === "relationship" && o.relation)
    .map((o) => ({
      id: o.id,
      label: o.label,
      subject: o.relation!.subject,
      object: o.relation!.object,
      cardinality: o.relation!.cardinality,
      directed: o.relation!.directed ?? true,
      kind: o.kind,
    }));

  const fp = createHash("sha256");
  for (const o of [...objects].sort((a, b) => a.id.localeCompare(b.id))) {
    fp.update(`${o.id}@${o.version}:${hashObject(o)}\n`);
  }

  return {
    root,
    org: loaded.config.org,
    domains: loaded.config.domains,
    loadedAt: new Date().toISOString(),
    fingerprint: `sha256:${fp.digest("hex").slice(0, 16)}`,
    objects,
    byId,
    lexicon,
    valueIndex,
    forward: graph.forward,
    reverse: graph.reverse,
    relEdges,
    refCount,
  };
}
