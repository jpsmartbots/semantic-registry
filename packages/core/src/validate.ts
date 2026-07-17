import { hashObject } from "./hash.js";
import type { LoadedRegistry } from "./load.js";
import type { PublishedManifest } from "./manifest.js";
import type { Problem } from "./problems.js";
import { ID_PREFIX_BY_TYPE, KG_LAYERS } from "./schema.js";
import { compareSemver } from "./version.js";

/**
 * Run all cross-object checks on a loaded registry. Includes the load-time
 * problems so a caller gets a single, complete list. A published `manifest`
 * (optional) enables drift checks: definition-changed-without-bump and version
 * downgrades.
 */
export function validateRegistry(
  loaded: LoadedRegistry,
  manifest?: PublishedManifest,
): Problem[] {
  const problems: Problem[] = [...loaded.problems];
  const { objects, index, files, config } = loaded;
  const knownDomains = new Set(config.domains);

  for (const obj of objects) {
    const file = files.get(obj.id);

    const expectedPrefix = ID_PREFIX_BY_TYPE[obj.type];
    if (!obj.id.startsWith(`${expectedPrefix}.`)) {
      problems.push({
        severity: "warning",
        code: "id-prefix",
        message: `id '${obj.id}' should start with '${expectedPrefix}.' for type '${obj.type}'`,
        objectId: obj.id,
        file,
      });
    }

    if (!obj.owner.trim()) {
      if (obj.status === "draft") {
        problems.push({
          severity: "warning",
          code: "owner-missing",
          message: "draft has no owner — assign a steward before approving",
          objectId: obj.id,
          file,
        });
      } else {
        problems.push({
          severity: "error",
          code: "owner-required",
          message: `owner is required to set status '${obj.status}' (only drafts may omit it)`,
          objectId: obj.id,
          file,
        });
      }
    }

    if (knownDomains.size > 0 && !knownDomains.has(obj.domain)) {
      problems.push({
        severity: "warning",
        code: "unknown-domain",
        message: `domain '${obj.domain}' is not declared in registry.config.yaml`,
        objectId: obj.id,
        file,
      });
    }

    for (const ref of obj.references) {
      const target = index.get(ref);
      if (!target) {
        problems.push({
          severity: "error",
          code: "orphaned-ref",
          message: `references unknown object '${ref}'`,
          objectId: obj.id,
          file,
        });
      } else if (target.status === "deprecated" && obj.status !== "deprecated") {
        problems.push({
          severity: "warning",
          code: "deprecated-ref",
          message: `references deprecated object '${ref}'`,
          objectId: obj.id,
          file,
        });
      }
    }

    if (obj.kind && !(KG_LAYERS as readonly string[]).includes(obj.kind)) {
      problems.push({
        severity: "warning",
        code: "unknown-kind",
        message: `kind '${obj.kind}' is not a standard KG layer (${KG_LAYERS.join(", ")})`,
        objectId: obj.id,
        file,
      });
    }

    if (obj.values && obj.values.length) {
      const seen = new Set<string>();
      for (const v of obj.values) {
        if (seen.has(v.value)) {
          problems.push({
            severity: "warning",
            code: "duplicate-value",
            message: `value '${v.value}' appears more than once in the value set`,
            objectId: obj.id,
            file,
          });
        }
        seen.add(v.value);
      }
    }

    if (obj.type === "relationship") {
      if (!obj.relation) {
        problems.push({
          severity: "error",
          code: "relation-required",
          message: "relationship requires a 'relation' block (subject, object, cardinality)",
          objectId: obj.id,
          file,
        });
      } else {
        for (const [role, ref] of [
          ["subject", obj.relation.subject],
          ["object", obj.relation.object],
        ] as const) {
          const target = index.get(ref);
          if (!target) {
            problems.push({
              severity: "error",
              code: "orphaned-ref",
              message: `relation.${role} references unknown object '${ref}'`,
              objectId: obj.id,
              file,
            });
          } else if (target.type !== "entity") {
            problems.push({
              severity: "warning",
              code: "relation-non-entity",
              message: `relation.${role} '${ref}' is a ${target.type}, not an entity`,
              objectId: obj.id,
              file,
            });
          }
        }
      }
    }

    const dbx = obj.binding?.databricks;
    if (dbx) {
      if (obj.type === "metric_view") {
        if (!dbx.source) {
          problems.push({
            severity: "error",
            code: "binding-source-required",
            message: "metric_view databricks binding requires a 'source'",
            objectId: obj.id,
            file,
          });
        }
        const members = objects.filter((o) => o.binding?.databricks?.view === obj.id);
        if (members.length === 0) {
          problems.push({
            severity: "warning",
            code: "empty-metric-view",
            message: "metric_view has no member metrics referencing it",
            objectId: obj.id,
            file,
          });
        }
      } else if (obj.type === "metric") {
        if (!dbx.view) {
          problems.push({
            severity: "error",
            code: "binding-view-required",
            message: "metric databricks binding requires a 'view' (parent metric_view id)",
            objectId: obj.id,
            file,
          });
        } else {
          const parent = index.get(dbx.view);
          if (!parent) {
            problems.push({
              severity: "error",
              code: "orphaned-ref",
              message: `binding.view references unknown metric_view '${dbx.view}'`,
              objectId: obj.id,
              file,
            });
          } else if (parent.type !== "metric_view") {
            problems.push({
              severity: "error",
              code: "binding-view-type",
              message: `binding.view '${dbx.view}' is not a metric_view`,
              objectId: obj.id,
              file,
            });
          }
        }
        if (!dbx.measure?.expr) {
          problems.push({
            severity: "error",
            code: "binding-measure-required",
            message: "metric databricks binding requires a 'measure' with an expr",
            objectId: obj.id,
            file,
          });
        }
      }
    }

    if (manifest) {
      const prev = manifest.objects[obj.id];
      if (prev) {
        const cmp = compareSemver(obj.version, prev.version);
        if (cmp < 0) {
          problems.push({
            severity: "error",
            code: "version-downgrade",
            message: `version ${obj.version} is lower than published ${prev.version}`,
            objectId: obj.id,
            file,
          });
        } else if (cmp === 0 && hashObject(obj) !== prev.hash) {
          problems.push({
            severity: "error",
            code: "unbumped-change",
            message: `definition changed but version ${obj.version} was not bumped`,
            objectId: obj.id,
            file,
          });
        }
      }
    }
  }

  return problems;
}
