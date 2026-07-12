import { contextObjectSchema } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";

function slug(id: string): string {
  return id.split(".")[1] ?? id;
}

/** Entity id → Neo4j node label, e.g. `entity.org_hierarchy` → `OrgHierarchy`. */
export function labelFor(entityId: string): string {
  return slug(entityId)
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("");
}

/** Relationship id → Neo4j relationship type, e.g. `rel.reports_to` → `REPORTS_TO`. */
export function relTypeFor(relId: string): string {
  return slug(relId).toUpperCase();
}

export interface CypherSchema {
  /** Individual executable statements (constraints), for deploy. */
  statements: string[];
  /** Full annotated script (comments + statements), for the published file. */
  script: string;
}

/**
 * Generate the Neo4j graph *schema* from the ontology: one uniqueness constraint
 * per entity label (on `id`), plus a comment map of the relationship types. Neo4j
 * has no DDL for relationship types themselves, so those are documented as the
 * canonical `(:Subject)-[:REL]->(:Object)` patterns.
 */
export function cypherSchema(entities: ContextObject[], relationships: ContextObject[]): CypherSchema {
  const labels = new Map(entities.map((e) => [e.id, labelFor(e.id)]));
  const statements = [...entities]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => {
      const label = labels.get(e.id)!;
      return `CREATE CONSTRAINT constraint_${label.toLowerCase()}_id IF NOT EXISTS FOR (n:${label}) REQUIRE n.id IS UNIQUE;`;
    });

  const relLines = [...relationships]
    .filter((r) => r.relation)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((r) => {
      const s = labels.get(r.relation!.subject) ?? labelFor(r.relation!.subject);
      const o = labels.get(r.relation!.object) ?? labelFor(r.relation!.object);
      return `// (:${s})-[:${relTypeFor(r.id)}]->(:${o})   ${r.relation!.cardinality}`;
    });

  const script = [
    "// Generated from the semantic registry — do not edit by hand.",
    "// Node uniqueness constraints (ontology schema). Relationship types below.",
    "",
    ...statements,
    "",
    "// Relationship types (canonical patterns; Neo4j has no DDL for these):",
    ...(relLines.length ? relLines : ["// (none)"]),
    "",
  ].join("\n");

  return { statements, script };
}

/**
 * Best-effort import: build draft entity + relationship objects from a Neo4j
 * `db.schema.visualization()` result (nodes carry labels; relationships carry a
 * type and endpoint labels). Endpoint→entity ids are matched by label.
 */
export function objectsFromNeo4jSchema(args: {
  domain: string;
  nodeLabels: string[];
  rels: { type: string; from: string; to: string }[];
  from: string;
}): ContextObject[] {
  const today = new Date().toISOString().slice(0, 10);
  const provenance = [{ source: `neo4j:${args.from}` }];
  const idForLabel = (label: string) => `entity.${label.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()}`;

  const entities = args.nodeLabels.map((label) =>
    contextObjectSchema.parse({
      id: idForLabel(label),
      type: "entity",
      label,
      definition: `Imported from Neo4j label '${label}'. TODO: confirm the business definition.`,
      domain: args.domain,
      owner: "",
      version: "0.1.0",
      effective_date: today,
      status: "draft",
      provenance,
    }),
  );

  const relationships = args.rels.map((r) =>
    contextObjectSchema.parse({
      id: `rel.${r.type.toLowerCase()}`,
      type: "relationship",
      label: r.type
        .toLowerCase()
        .split("_")
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" "),
      definition: `Imported from Neo4j relationship type '${r.type}'. TODO: confirm the business definition.`,
      domain: args.domain,
      owner: "",
      version: "0.1.0",
      effective_date: today,
      status: "draft",
      relation: {
        subject: idForLabel(r.from),
        object: idForLabel(r.to),
        cardinality: "many_to_many",
        directed: true,
      },
      provenance,
    }),
  );

  return [...entities, ...relationships];
}
