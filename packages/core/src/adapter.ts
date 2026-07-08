import type { ContextObject } from "./schema.js";
import type { RegistryConfig } from "./config.js";

/** A single file an adapter wants written, relative to the target's output dir. */
export interface Artifact {
  /** Path relative to `dist/<target>/`, e.g. `hr/active_employee.context.md`. */
  path: string;
  content: string;
}

/** Context handed to an adapter when it generates artifacts. */
export interface GenerateContext {
  config: RegistryConfig;
  /** Per-adapter options from `adapters.config.yaml`. */
  options: Record<string, unknown>;
}

/**
 * An adapter is a pure function of (objects, context) -> files. It performs no
 * I/O; the CLI is responsible for writing the returned artifacts to disk. This
 * keeps adapters trivially testable and side-effect free.
 */
export interface Adapter {
  /** Stable target name, e.g. `claude`, `databricks`. Matches config keys. */
  readonly name: string;
  generate(objects: ContextObject[], ctx: GenerateContext): Artifact[];
}
