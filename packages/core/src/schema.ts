import { z } from "zod";

/**
 * The set of context-object types the registry governs. Each maps to a
 * canonical id prefix (see {@link ID_PREFIX_BY_TYPE}).
 */
export const OBJECT_TYPES = [
  "business_term",
  "metric",
  "metric_view",
  "entity",
  "relationship",
  "business_rule",
  "source_mapping",
  "agent_contract",
  "feedback_signal",
] as const;

export type ObjectType = (typeof OBJECT_TYPES)[number];

/** Canonical id prefix for each object type, e.g. `term.active_employee`. */
export const ID_PREFIX_BY_TYPE: Record<ObjectType, string> = {
  business_term: "term",
  metric: "metric",
  metric_view: "view",
  entity: "entity",
  relationship: "rel",
  business_rule: "rule",
  source_mapping: "source",
  agent_contract: "agent",
  feedback_signal: "feedback",
};

export const CARDINALITIES = ["one_to_one", "one_to_many", "many_to_one", "many_to_many"] as const;
export type Cardinality = (typeof CARDINALITIES)[number];

/**
 * Knowledge-graph layers — the *kind* of an entity or relationship. A default,
 * extensible vocabulary: orgs may add their own (validation warns, not errors).
 */
export const KG_LAYERS = ["temporal", "factual", "process", "authority", "decision", "risk"] as const;
export type KgLayer = (typeof KG_LAYERS)[number];

export const OBJECT_STATUSES = ["draft", "approved", "deprecated"] as const;
export type ObjectStatus = (typeof OBJECT_STATUSES)[number];

/** Strict-ish semver: major.minor.patch, optional pre-release/build ignored for v0. */
export const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/** Object ids look like `prefix.snake_case_name`. */
export const OBJECT_ID_RE = /^[a-z_]+\.[a-z0-9_]+$/;

const sourceMapping = z.object({
  platform: z.string().min(1),
  ref: z.string().min(1),
});
export type SourceMapping = z.infer<typeof sourceMapping>;

/**
 * A controlled-vocabulary value — a canonical allowed value plus the aliases seen
 * in the data (e.g. `us-east-1` aliased as "North Virginia"). Captures the meaning
 * that lives in a column's distinct values.
 */
const valueEntry = z
  .object({
    value: z.string().min(1),
    label: z.string().optional(),
    aliases: z.array(z.string()).default([]),
  })
  .passthrough();
export type ValueEntry = z.infer<typeof valueEntry>;

/**
 * Where a definition's meaning came from — the audit trail for tribal knowledge
 * captured from workshops, transcripts, or existing platform artifacts. A decided
 * fact's only ground is the decision, so we record where the decision was voiced.
 */
const provenanceEntry = z
  .object({
    source: z.string().min(1),
    ref: z.string().optional(),
    quote: z.string().optional(),
  })
  .strict();
export type ProvenanceEntry = z.infer<typeof provenanceEntry>;

/**
 * Platform binding — the *executable* implementation of a definition, kept
 * alongside its meaning so an adapter can compile a deployable artifact. Optional:
 * a semantics-only object omits it and adapters emit description/instructions only.
 * Business stewards author the meaning; data engineers add the binding.
 */
// Dimension/measure entries require name + expr but pass through everything else
// the platform spec carries (comment, display_name, synonyms, format, …) so an
// imported Metric View round-trips losslessly.
const dimensionBinding = z
  .object({ name: z.string().min(1), expr: z.string().min(1) })
  .passthrough();

const measureBinding = z
  .object({ name: z.string().min(1), expr: z.string().min(1) })
  .passthrough();
export type MeasureBinding = z.infer<typeof measureBinding>;

/**
 * Databricks binding. Its shape depends on the object type (enforced in
 * validate.ts, kept as one permissive schema here):
 * - a `metric_view` sets the container fields (`source`, `joins`, `dimensions`, …);
 * - a `metric` sets `view` (its parent metric_view id) + a single `measure`.
 */
const databricksBinding = z
  .object({
    version: z.union([z.string(), z.number()]).optional(),
    // metric_view container fields
    source: z.string().min(1).optional(),
    filter: z.string().optional(),
    comment: z.string().optional(),
    joins: z.array(z.record(z.string(), z.unknown())).optional(),
    dimensions: z.array(dimensionBinding).default([]),
    // metric (member) fields
    view: z.string().regex(OBJECT_ID_RE).optional(),
    measure: measureBinding.optional(),
  })
  .passthrough();
export type DatabricksBinding = z.infer<typeof databricksBinding>;

const binding = z
  .object({
    databricks: databricksBinding.optional(),
  })
  .strict();
export type Binding = z.infer<typeof binding>;

/**
 * The graph edge for a `relationship` object: which entities it connects, its
 * cardinality and direction. Ontology only — no instance data.
 */
const relation = z
  .object({
    subject: z.string().regex(OBJECT_ID_RE),
    object: z.string().regex(OBJECT_ID_RE),
    cardinality: z.enum(CARDINALITIES),
    directed: z.boolean().default(true),
    inverse_label: z.string().optional(),
  })
  .strict();
export type Relation = z.infer<typeof relation>;

export const contextObjectSchema = z
  .object({
    id: z.string().regex(OBJECT_ID_RE, "id must be `prefix.snake_case_name`"),
    type: z.enum(OBJECT_TYPES),
    label: z.string().min(1),
    definition: z.string().min(1),
    domain: z.string().min(1),
    // Optional at the schema level so freshly-captured drafts (whose steward is
    // often unknown) still validate. An owner is *required to approve* — enforced
    // in validate.ts, not here. Missing/null normalizes to "".
    owner: z
      .string()
      .nullish()
      .transform((v) => v ?? ""),
    version: z.string().regex(SEMVER_RE, "version must be semver (major.minor.patch)"),
    effective_date: z.string().min(1),
    status: z.enum(OBJECT_STATUSES).default("draft"),
    kind: z.string().optional(),
    entities: z.array(z.string()).default([]),
    references: z.array(z.string().regex(OBJECT_ID_RE)).default([]),
    synonyms: z.array(z.string()).default([]),
    examples: z.array(z.string()).default([]),
    counter_examples: z.array(z.string()).default([]),
    values: z.array(valueEntry).optional(),
    target_platforms: z.array(z.string()).default([]),
    source_mappings: z.array(sourceMapping).default([]),
    relation: relation.optional(),
    binding: binding.optional(),
    provenance: z.array(provenanceEntry).optional(),
    published: z.record(z.string(), z.string()).optional(),
  })
  .strict();

/** A context object as authored (before defaults are applied). */
export type ContextObjectInput = z.input<typeof contextObjectSchema>;
/** A fully-resolved context object (defaults applied). */
export type ContextObject = z.infer<typeof contextObjectSchema>;
