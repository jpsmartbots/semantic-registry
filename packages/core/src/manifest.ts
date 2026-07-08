import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SCHEMA_VERSION } from "./config.js";
import { hashObject } from "./hash.js";
import type { ContextObject } from "./schema.js";

/** Path of the published-state manifest, relative to the registry root. */
export const MANIFEST_PATH = ".smartbots/published.json";

export interface ManifestEntry {
  version: string;
  /** Meaning-hash at publish time (see {@link hashObject}). */
  hash: string;
}

export interface PublishedManifest {
  schema_version: number;
  published_at: string;
  objects: Record<string, ManifestEntry>;
}

export function emptyManifest(): PublishedManifest {
  return { schema_version: SCHEMA_VERSION, published_at: "", objects: {} };
}

export function loadManifest(root: string): PublishedManifest {
  const p = join(root, MANIFEST_PATH);
  if (!existsSync(p)) return emptyManifest();
  try {
    const parsed = JSON.parse(readFileSync(p, "utf8")) as PublishedManifest;
    return { ...emptyManifest(), ...parsed, objects: parsed.objects ?? {} };
  } catch {
    return emptyManifest();
  }
}

export function buildManifest(objects: ContextObject[]): PublishedManifest {
  const entries: Record<string, ManifestEntry> = {};
  for (const obj of objects) {
    entries[obj.id] = { version: obj.version, hash: hashObject(obj) };
  }
  return {
    schema_version: SCHEMA_VERSION,
    published_at: new Date().toISOString(),
    objects: entries,
  };
}

export function writeManifest(root: string, manifest: PublishedManifest): void {
  const p = join(root, MANIFEST_PATH);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(manifest, null, 2) + "\n");
}
