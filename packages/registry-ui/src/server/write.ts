import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  contextObjectSchema,
  loadManifest,
  loadRegistry,
  objectRelPath,
  slugFromName,
  stringifyObject,
  validateRegistry,
} from "@smartbots/registry-core";
import type { ContextObject, Problem } from "@smartbots/registry-core";

/** Repo-relative YAML path for an object (domains/<domain>/<folder>/<slug>.yaml). */
export function objectPath(obj: Pick<ContextObject, "id" | "type" | "domain">): string {
  return objectRelPath(obj.domain, obj.type, slugFromName(obj.id));
}

/** Serialize + write an object to its canonical file. Mirrors the CLI `import` writer. */
export function writeObject(root: string, obj: ContextObject): string {
  const rel = objectPath(obj);
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, stringifyObject(obj));
  return rel;
}

/** Delete an object's file. Returns the removed path, or null if it did not exist. */
export function deleteObject(root: string, obj: Pick<ContextObject, "id" | "type" | "domain">): string | null {
  const rel = objectPath(obj);
  const abs = join(root, rel);
  if (!existsSync(abs)) return null;
  rmSync(abs);
  return rel;
}

export interface ValidationResult {
  /** Normalized object when the shape is valid; null when it failed schema parsing. */
  object: ContextObject | null;
  /** Schema problems (shape) plus cross-object problems attributed to this object. */
  problems: Problem[];
}

/**
 * Validate a candidate object the way `loadRegistry` validates a file: schema
 * (shape) via `contextObjectSchema.safeParse`, then — if the shape is valid —
 * cross-object integrity by splicing the candidate into the current registry and
 * running `validateRegistry`. A null `object` means the shape is invalid (caller
 * should refuse the write); a non-null `object` with error `problems` means the
 * write is allowed as a draft but the steward should see the issues.
 */
export function validateCandidate(root: string, raw: unknown, opts: { isNew?: boolean } = {}): ValidationResult {
  const parsed = contextObjectSchema.safeParse(raw);
  if (!parsed.success) {
    const problems: Problem[] = parsed.error.issues.map((issue) => ({
      severity: "error",
      code: "schema",
      message: `${issue.path.join(".") || "(root)"}: ${issue.message}`,
    }));
    return { object: null, problems };
  }
  const object = parsed.data as ContextObject;

  const loaded = loadRegistry(root);
  if (opts.isNew && loaded.index.has(object.id)) {
    return {
      object: null,
      problems: [{ severity: "error", code: "duplicate-id", message: `object '${object.id}' already exists`, objectId: object.id }],
    };
  }

  // Splice the candidate in (replace by id, or append when new) and re-validate.
  const objects = loaded.objects.filter((o) => o.id !== object.id);
  objects.push(object);
  const index = new Map(objects.map((o) => [o.id, o]));
  const spliced = { ...loaded, objects, index };
  const manifest = loadManifest(root);
  const problems = validateRegistry(spliced, manifest).filter((p) => p.objectId === object.id);

  return { object, problems };
}
