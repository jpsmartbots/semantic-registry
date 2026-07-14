import { Router } from "express";
import {
  buildDependencyGraph,
  FOLDER_BY_TYPE,
  ID_PREFIX_BY_TYPE,
  loadManifest,
  loadRegistry,
  OBJECT_STATUSES,
  OBJECT_TYPES,
  plan,
  validateRegistry,
} from "@smartbots/registry-core";
import { getGitInfo } from "./git.js";

/**
 * Read-only API for the authoring UI. Every route is a GET — all mutations happen
 * on the terminal (`registry new/import/deploy/rename-domain`, git). The UI never
 * writes.
 */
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

  r.get("/plan", (_req, res) => {
    const loaded = loadRegistry(root);
    const manifest = loadManifest(root);
    res.json(plan(loaded, manifest));
  });

  // Ontology graph: entity nodes + relationship edges (schema only, no instances).
  r.get("/graph", (_req, res) => {
    const loaded = loadRegistry(root);
    const nodes = loaded.objects
      .filter((o) => o.type === "entity")
      .map((o) => ({ id: o.id, label: o.label, domain: o.domain, status: o.status, kind: o.kind }));
    const edges = loaded.objects
      .filter((o) => o.type === "relationship" && o.relation)
      .map((o) => ({
        id: o.id,
        label: o.label,
        subject: o.relation!.subject,
        object: o.relation!.object,
        cardinality: o.relation!.cardinality,
        status: o.status,
        kind: o.kind,
      }));
    res.json({ nodes, edges });
  });

  r.get("/git/status", (_req, res) => {
    res.json(getGitInfo(root));
  });

  return r;
}
