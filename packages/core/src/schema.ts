import { z } from "zod";

/**
 * The set of context-object types the registry governs. Each maps to a
 * canonical id prefix (see {@link ID_PREFIX_BY_TYPE}).
 */
export const OBJECT_TYPES = [
  "business_term",
  "metric",
  "entity",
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
  entity: "entity",
  business_rule: "rule",
  source_mapping: "source",
  agent_contract: "agent",
  feedback_signal: "feedback",
};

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

export const contextObjectSchema = z
  .object({
    id: z.string().regex(OBJECT_ID_RE, "id must be `prefix.snake_case_name`"),
    type: z.enum(OBJECT_TYPES),
    label: z.string().min(1),
    definition: z.string().min(1),
    domain: z.string().min(1),
    owner: z.string().min(1),
    version: z.string().regex(SEMVER_RE, "version must be semver (major.minor.patch)"),
    effective_date: z.string().min(1),
    status: z.enum(OBJECT_STATUSES).default("draft"),
    entities: z.array(z.string()).default([]),
    references: z.array(z.string().regex(OBJECT_ID_RE)).default([]),
    synonyms: z.array(z.string()).default([]),
    examples: z.array(z.string()).default([]),
    counter_examples: z.array(z.string()).default([]),
    target_platforms: z.array(z.string()).default([]),
    source_mappings: z.array(sourceMapping).default([]),
    published: z.record(z.string(), z.string()).optional(),
  })
  .strict();

/** A context object as authored (before defaults are applied). */
export type ContextObjectInput = z.input<typeof contextObjectSchema>;
/** A fully-resolved context object (defaults applied). */
export type ContextObject = z.infer<typeof contextObjectSchema>;
