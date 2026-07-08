import { z } from "zod";

/** Semver-major of the object schema this framework understands. */
export const SCHEMA_VERSION = 1;

export const governanceSchema = z
  .object({
    model: z.enum(["pr-review", "open-audit"]).default("pr-review"),
    breaking_change: z.enum(["gate", "warn"]).default("gate"),
  })
  .default({ model: "pr-review", breaking_change: "gate" });

export const registryConfigSchema = z
  .object({
    org: z.string().min(1),
    schema_version: z.number().int().positive().default(SCHEMA_VERSION),
    domains: z.array(z.string()).default([]),
    governance: governanceSchema,
  })
  .strict();

export type RegistryConfig = z.infer<typeof registryConfigSchema>;

export const adapterEntrySchema = z
  .object({
    enabled: z.boolean().default(true),
    options: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

export const adaptersConfigSchema = z
  .object({
    adapters: z.record(z.string(), adapterEntrySchema).default({}),
  })
  .strict();

export type AdaptersConfig = z.infer<typeof adaptersConfigSchema>;
export type AdapterEntry = z.infer<typeof adapterEntrySchema>;
