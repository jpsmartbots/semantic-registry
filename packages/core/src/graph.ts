import type { ContextObject } from "./schema.js";

export interface DependencyGraph {
  /** id -> ids this object references (resolved to known objects). */
  forward: Map<string, Set<string>>;
  /** id -> ids that reference this object. */
  reverse: Map<string, Set<string>>;
}

/**
 * Resolve an `entities`/`references` token to a known object id. `references`
 * already carry full ids; `entities` may be bare names (`employee`) that map to
 * `entity.employee`. Returns null when nothing matches.
 */
function resolveRef(token: string, index: Map<string, ContextObject>): string | null {
  if (index.has(token)) return token;
  const asEntity = `entity.${token}`;
  if (index.has(asEntity)) return asEntity;
  return null;
}

export function buildDependencyGraph(objects: ContextObject[]): DependencyGraph {
  const index = new Map(objects.map((o) => [o.id, o]));
  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  for (const o of objects) {
    forward.set(o.id, new Set());
    reverse.set(o.id, new Set());
  }
  for (const o of objects) {
    const viewRef = o.binding?.databricks?.view;
    const relRefs = o.relation ? [o.relation.subject, o.relation.object] : [];
    const tokens = [...o.references, ...o.entities, ...(viewRef ? [viewRef] : []), ...relRefs];
    for (const token of tokens) {
      const target = resolveRef(token, index);
      if (!target || target === o.id) continue;
      forward.get(o.id)!.add(target);
      reverse.get(target)!.add(o.id);
    }
  }
  return { forward, reverse };
}

/**
 * All objects (transitively) affected when `changedIds` change — i.e. everything
 * that references them, following reverse edges. The changed ids themselves are
 * not included.
 */
export function affectedBy(graph: DependencyGraph, changedIds: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const stack = [...changedIds];
  while (stack.length) {
    const id = stack.pop()!;
    for (const dependent of graph.reverse.get(id) ?? []) {
      if (!seen.has(dependent)) {
        seen.add(dependent);
        stack.push(dependent);
      }
    }
  }
  for (const id of changedIds) seen.delete(id);
  return seen;
}
