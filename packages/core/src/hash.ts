import { createHash } from "node:crypto";
import type { ContextObject } from "./schema.js";

/** Deterministic JSON with sorted keys, so hashing is stable across authoring. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/**
 * Content hash of an object's *meaning* — everything except `version` and the
 * `published` bookkeeping. Used to detect "definition changed but version not
 * bumped".
 */
export function hashObject(obj: ContextObject): string {
  // Exclude version, publish bookkeeping, and provenance — provenance records
  // where the meaning came from, not the meaning itself, so editing it must not
  // force a version bump.
  const { version: _version, published: _published, provenance: _provenance, ...rest } = obj;
  return createHash("sha256").update(stableStringify(rest)).digest("hex").slice(0, 16);
}
