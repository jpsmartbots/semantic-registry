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
import type { ContextObject } from "@smartbots/registry-core";
import { getGitInfo, commitAndPush, listBranches, switchBranch } from "./git.js";
import { deleteObject, objectPath, validateCandidate, writeObject } from "./write.js";

export interface RouteOptions {
  /** When true the server mounts GET routes only — no writes (the legacy mode). */
  readOnly?: boolean;
}

const PROTECTED_BRANCHES = new Set(["main", "master"]);

/**
 * API for the authoring UI. GET routes read the registry; when not `readOnly`,
 * write routes edit the working tree as drafts and `git/propose` commits them to a
 * feature branch (never a protected branch) so PR review stays the approval gate.
 */
export function createRoutes(root: string, opts: RouteOptions = {}): Router {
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
      readOnly: !!opts.readOnly,
    });
  });

  r.get("/registry", (_req, res) => {
    const loaded = loadRegistry(root);
    const manifest = loadManifest(root);
    const problems = validateRegistry(loaded, manifest);
    res.json({
      config: loaded.config,
      git: getGitInfo(root),
      readOnly: !!opts.readOnly,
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

  // Attempts (branches): list is read-only and always available.
  r.get("/branches", (_req, res) => {
    res.json(listBranches(root));
  });

  // Working-tree changes scoped to registry object files (the pending-changes tray).
  r.get("/changes", (_req, res) => {
    const info = getGitInfo(root);
    const changes = info.changedFiles.filter((f) => f.startsWith("domains/"));
    res.json({ isRepo: info.isRepo, branch: info.branch, hasRemote: info.hasRemote, changes });
  });

  if (opts.readOnly) return r;

  // ---- write routes (edit the working tree as drafts) ----

  r.put("/objects/:id", (req, res) => {
    const body = req.body as ContextObject;
    if (!body || body.id !== req.params.id) {
      return res.status(400).json({ error: "body.id must match the :id in the path" });
    }
    const { object, problems } = validateCandidate(root, body, { isNew: false });
    if (!object) return res.status(422).json({ problems });
    const file = writeObject(root, object);
    res.json({ ok: true, file, problems });
  });

  r.post("/objects", (req, res) => {
    const { object, problems } = validateCandidate(root, req.body, { isNew: true });
    if (!object) {
      const dup = problems.some((p) => p.code === "duplicate-id");
      return res.status(dup ? 409 : 422).json({ problems });
    }
    const file = writeObject(root, object);
    res.status(201).json({ ok: true, file, problems });
  });

  r.delete("/objects/:id", (req, res) => {
    const loaded = loadRegistry(root);
    const obj = loaded.index.get(req.params.id);
    if (!obj) return res.status(404).json({ error: `Object '${req.params.id}' not found` });
    const file = deleteObject(root, obj);
    res.json({ ok: true, file });
  });

  // Apply a shallow field patch (e.g. { status: "approved" }) to many objects.
  r.post("/objects/bulk", (req, res) => {
    const { ids, patch } = (req.body ?? {}) as { ids?: string[]; patch?: Record<string, unknown> };
    if (!Array.isArray(ids) || !patch || typeof patch !== "object") {
      return res.status(400).json({ error: "body must be { ids: string[], patch: object }" });
    }
    const loaded = loadRegistry(root);
    const results = ids.map((id) => {
      const existing = loaded.index.get(id);
      if (!existing) return { id, ok: false, problems: [{ severity: "error", code: "not-found", message: `'${id}' not found` }] };
      const candidate = { ...existing, ...patch };
      const { object, problems } = validateCandidate(root, candidate, { isNew: false });
      if (!object) return { id, ok: false, problems };
      const file = writeObject(root, object);
      return { id, ok: true, file, problems };
    });
    res.json({ results });
  });

  // Commit the pending registry changes to a feature branch (→ PR). Never a
  // protected branch: PR review stays the approval gate.
  r.post("/git/propose", (req, res) => {
    const { message, branch, push } = (req.body ?? {}) as { message?: string; branch?: string; push?: boolean };
    if (!message || !branch) return res.status(400).json({ error: "message and branch are required" });
    if (PROTECTED_BRANCHES.has(branch)) {
      return res.status(400).json({ error: `refusing to commit onto protected branch '${branch}' — use a feature branch` });
    }
    const info = getGitInfo(root);
    const paths = info.changedFiles.filter((f) => f.startsWith("domains/"));
    if (!paths.length) return res.status(400).json({ error: "no pending registry changes to propose" });
    const result = commitAndPush({ root, message, branch, push, paths });
    res.status(result.ok ? 200 : 400).json(result);
  });

  // Switch to / create an attempt (branch).
  r.post("/git/switch", (req, res) => {
    const { name, create } = (req.body ?? {}) as { name?: string; create?: boolean };
    if (!name) return res.status(400).json({ error: "name is required" });
    if (create && PROTECTED_BRANCHES.has(name)) {
      return res.status(400).json({ error: `cannot create a protected branch named '${name}'` });
    }
    const result = switchBranch({ root, name, create: !!create });
    res.status(result.ok ? 200 : 400).json(result);
  });

  return r;
}
