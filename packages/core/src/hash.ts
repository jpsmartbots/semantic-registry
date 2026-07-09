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
  // Hash the *meaning* only. Lifecycle/governance metadata — version, status,
  // owner, effective_date, provenance, publish bookkeeping — is excluded, so
  // approving a draft (assigning an owner, flipping status) never looks like an
  // unversioned change to the definition.
  const {
    version: _version,
    status: _status,
    owner: _owner,
    effective_date: _effectiveDate,
    provenance: _provenance,
    published: _published,
    ...meaning
  } = obj;
  return createHash("sha256").update(stableStringify(meaning)).digest("hex").slice(0, 16);
}
