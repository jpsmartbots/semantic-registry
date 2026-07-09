import { Router } from "express";
import {
  affectedBy,
  buildDependencyGraph,
  contextObjectSchema,
  FOLDER_BY_TYPE,
  ID_PREFIX_BY_TYPE,
  loadManifest,
  loadRegistry,
  objectRelPath,
  OBJECT_STATUSES,
  OBJECT_TYPES,
  plan,
  slugFromName,
  validateRegistry,
} from "@smartbots/registry-core";
import type { ContextObject, LoadedRegistry } from "@smartbots/registry-core";
import { commitAndPush, getGitInfo } from "./git.js";
import { writeObject } from "./write.js";

/** Merge a candidate object into a loaded registry (replace-by-id), for dry-run validation. */
function mergeCandidate(loaded: LoadedRegistry, candidate: ContextObject): LoadedRegistry {
  const objects = loaded.objects
    .filter((o) => o.id !== candidate.id)
    .concat(candidate)
    .sort((a, b) => a.id.localeCompare(b.id));
  const index = new Map(objects.map((o) => [o.id, o]));
  const files = new Map(loaded.files);
  files.set(candidate.id, objectRelPath(candidate.domain, candidate.type, slugFromName(candidate.id)));
  return { ...loaded, objects, index, files, problems: [] };
}

function blastRadius(loaded: LoadedRegistry, id: string) {
  const graph = buildDependencyGraph(loaded.objects);
  const affectedObjects = [...affectedBy(graph, [id])].sort();
  const platforms = new Set<string>();
  const self = loaded.index.get(id);
  if (self) for (const p of self.target_platforms) platforms.add(p);
  for (const dep of affectedObjects) {
    const obj = loaded.index.get(dep);
    if (obj) for (const p of obj.target_platforms) platforms.add(p);
  }
  return { affectedObjects, affectedPlatforms: [...platforms].sort() };
}

export function createRoutes(root: string): Router {
  const r = Router();

  r.get("/schema", (_req, res) => {
    const { adapters } = loadRegistry(root);
    const enabled = Object.entries(adapters.adapters)
      .filter(([, v]) => v.enabled)
      .map(([n]) => n);
    const platformSuggestions = [...new Set([...enabled, "glean", "powerbi", "neo4j"])];
    res.json({
      types: OBJECT_TYPES,
      idPrefixes: ID_PREFIX_BY_TYPE,
      folders: FOLDER_BY_TYPE,
      statuses: OBJECT_STATUSES,
      platformSuggestions,
    });
  });

  r.get("/registry", (_req, res) => {
    const loaded = loadRegistry(root);
    const manifest = loadManifest(root);
    const problems = validateRegistry(loaded, manifest);
    res.json({
      config: loaded.config,
      git: getGitInfo(root),
      objects: loaded.objects.map((o) => ({
        id: o.id,
        type: o.type,
        label: o.label,
        version: o.version,
        owner: o.owner,
        status: o.status,
        domain: o.domain,
      })),
      problemCounts: {
        errors: problems.filter((p) => p.severity === "error").length,
        warnings: problems.filter((p) => p.severity === "warning").length,
      },
      problems,
    });
  });

  r.get("/objects/:id", (req, res) => {
    const loaded = loadRegistry(root);
    const obj = loaded.index.get(req.params.id);
    if (!obj) return res.status(404).json({ error: `Object '${req.params.id}' not found` });
    const graph = buildDependencyGraph(loaded.objects);
    res.json({
      object: obj,
      references: [...(graph.forward.get(obj.id) ?? [])].sort(),
      referencedBy: [...(graph.reverse.get(obj.id) ?? [])].sort(),
      file: loaded.files.get(obj.id),
    });
  });

  r.post("/objects/validate", (req, res) => {
    const parsed = contextObjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.json({ ok: false, issues: parsed.error.issues, problems: [], affectedObjects: [], affectedPlatforms: [] });
    }
    const loaded = loadRegistry(root);
    const manifest = loadManifest(root);
    const merged = mergeCandidate(loaded, parsed.data);
    const problems = validateRegistry(merged, manifest).filter(
      (p) => p.objectId === parsed.data.id || !p.objectId,
    );
    res.json({ ok: problems.every((p) => p.severity !== "error"), issues: [], problems, ...blastRadius(merged, parsed.data.id) });
  });

  r.post("/objects", (req, res) => {
    const parsed = contextObjectSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, issues: parsed.error.issues });
    }
    const path = writeObject(root, parsed.data);
    const loaded = loadRegistry(root);
    const manifest = loadManifest(root);
    const problems = validateRegistry(loaded, manifest);
    res.json({ ok: true, path, problems });
  });

  r.get("/plan", (_req, res) => {
    const loaded = loadRegistry(root);
    const manifest = loadManifest(root);
    res.json(plan(loaded, manifest));
  });

  r.get("/git/status", (_req, res) => {
    res.json(getGitInfo(root));
  });

  r.post("/git/commit", (req, res) => {
    const message = String(req.body?.message ?? "").trim();
    if (!message) return res.status(400).json({ ok: false, error: "commit message is required" });
    try {
      const result = commitAndPush({
        root,
        message,
        branch: req.body?.branch ? String(req.body.branch) : undefined,
        push: Boolean(req.body?.push),
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });

  return r;
}
