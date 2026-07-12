import { join } from "node:path";
import { ID_PREFIX_BY_TYPE, OBJECT_TYPES } from "./schema.js";
import type { ObjectType } from "./schema.js";

/** Folder (under domains/<domain>/) that holds each object type's files. */
export const FOLDER_BY_TYPE: Record<ObjectType, string> = {
  business_term: "terms",
  metric: "metrics",
  metric_view: "metric_views",
  entity: "entities",
  relationship: "relationships",
  business_rule: "rules",
  source_mapping: "sources",
  agent_contract: "agents",
  feedback_signal: "feedback",
};

/** Accepts a full type (`business_term`) or an id prefix (`term`). */
const TYPE_BY_ALIAS: Record<string, ObjectType> = (() => {
  const map: Record<string, ObjectType> = {};
  for (const t of OBJECT_TYPES) {
    map[t] = t;
    map[ID_PREFIX_BY_TYPE[t]] = t;
  }
  return map;
})();

/** Resolve a type name or id prefix to a canonical ObjectType, or null. */
export function resolveType(input: string): ObjectType | null {
  return TYPE_BY_ALIAS[input] ?? null;
}

/** Reduce an arbitrary name (possibly `prefix.name`) to a bare snake_case slug. */
export function slugFromName(name: string): string {
  return name.replace(/^.*\./, "");
}

/** Canonical id for a type + slug, e.g. (`business_term`, `active_employee`) -> `term.active_employee`. */
export function idFor(type: ObjectType, slug: string): string {
  return `${ID_PREFIX_BY_TYPE[type]}.${slug}`;
}

/** Path (relative to the registry root) where an object's YAML lives. */
export function objectRelPath(domain: string, type: ObjectType, slug: string): string {
  return join("domains", domain, FOLDER_BY_TYPE[type], `${slug}.yaml`);
}
