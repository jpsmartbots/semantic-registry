import { stringify as stringifyYaml } from "yaml";
import type { ContextObject } from "./schema.js";

/**
 * Serialize a context object to canonical YAML with a stable, human-friendly
 * field order (matching how objects are authored). Empty optional arrays are
 * kept so the file shows the full shape the steward can fill in.
 */
export function stringifyObject(obj: ContextObject): string {
  const ordered: Record<string, unknown> = {
    id: obj.id,
    type: obj.type,
    label: obj.label,
    definition: obj.definition,
    domain: obj.domain,
    owner: obj.owner,
    version: obj.version,
    effective_date: obj.effective_date,
    status: obj.status,
    ...(obj.kind ? { kind: obj.kind } : {}),
    synonyms: obj.synonyms,
    counter_examples: obj.counter_examples,
    ...(obj.values && obj.values.length ? { values: obj.values } : {}),
    entities: obj.entities,
    references: obj.references,
    target_platforms: obj.target_platforms,
    source_mappings: obj.source_mappings,
  };
  if (obj.relation) ordered.relation = obj.relation;
  if (obj.binding) ordered.binding = obj.binding;
  if (obj.provenance && obj.provenance.length) ordered.provenance = obj.provenance;
  if (obj.published) ordered.published = obj.published;
  return stringifyYaml(ordered, { lineWidth: 0 });
}
