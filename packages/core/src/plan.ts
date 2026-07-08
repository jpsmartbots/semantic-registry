import { affectedBy, buildDependencyGraph } from "./graph.js";
import { hashObject } from "./hash.js";
import type { LoadedRegistry } from "./load.js";
import { emptyManifest } from "./manifest.js";
import type { PublishedManifest } from "./manifest.js";
import type { ContextObject } from "./schema.js";
import { classifyVersionChange, isBreaking } from "./version.js";
import type { ChangeLevel } from "./version.js";

export interface ChangeEntry {
  id: string;
  from: string | null;
  to: string | null;
  level: ChangeLevel;
  breaking: boolean;
}

export interface PlanResult {
  added: ChangeEntry[];
  changed: ChangeEntry[];
  removed: ChangeEntry[];
  /** Objects that (transitively) reference something that changed. */
  affectedObjects: string[];
  /** Platforms that must be re-published as a result. */
  affectedPlatforms: string[];
  breakingCount: number;
}

/**
 * Diff the working registry against the published manifest. `added`/`changed`/
 * `removed` describe what would publish; `affectedObjects`/`affectedPlatforms`
 * are the blast radius via the dependency graph.
 */
export function plan(loaded: LoadedRegistry, manifest?: PublishedManifest): PlanResult {
  const prev = manifest ?? emptyManifest();
  const byId = new Map(loaded.objects.map((o) => [o.id, o]));

  const added: ChangeEntry[] = [];
  const changed: ChangeEntry[] = [];
  const removed: ChangeEntry[] = [];

  for (const obj of loaded.objects) {
    const prior = prev.objects[obj.id];
    if (!prior) {
      added.push(entry(obj.id, null, obj.version, "new"));
      continue;
    }
    const versionChanged = prior.version !== obj.version;
    const meaningChanged = prior.hash !== hashObject(obj);
    if (!versionChanged && !meaningChanged) continue;
    const level = versionChanged
      ? classifyVersionChange(prior.version, obj.version)
      : "minor";
    changed.push(entry(obj.id, prior.version, obj.version, level));
  }

  for (const id of Object.keys(prev.objects)) {
    if (!byId.has(id)) {
      removed.push(entry(id, prev.objects[id]!.version, null, "removed"));
    }
  }

  const changedIds = [...added, ...changed, ...removed].map((c) => c.id);
  const graph = buildDependencyGraph(loaded.objects);
  const affected = affectedBy(graph, changedIds);

  const platforms = new Set<string>();
  const platformSources = [
    ...added.map((c) => c.id),
    ...changed.map((c) => c.id),
    ...affected,
  ];
  for (const id of platformSources) {
    const obj = byId.get(id);
    if (obj) for (const p of obj.target_platforms) platforms.add(p);
  }

  const breakingCount = [...added, ...changed, ...removed].filter((c) => c.breaking).length;

  return {
    added,
    changed,
    removed,
    affectedObjects: [...affected].sort(),
    affectedPlatforms: [...platforms].sort(),
    breakingCount,
  };
}

export function hasChanges(result: PlanResult): boolean {
  return result.added.length + result.changed.length + result.removed.length > 0;
}

function entry(id: string, from: string | null, to: string | null, level: ChangeLevel): ChangeEntry {
  return { id, from, to, level, breaking: isBreaking(level) };
}

/** Convenience for adapters/CLI: only objects still present (added or changed). */
export function objectsToPublish(loaded: LoadedRegistry): ContextObject[] {
  return loaded.objects;
}
