from __future__ import annotations

from typing import List, Optional

from .hash import hash_object
from .load import LoadedRegistry
from .manifest import PublishedManifest
from .problems import Problem, problem
from .schema import ID_PREFIX_BY_TYPE, KG_LAYERS
from .version import compare_semver


def validate_registry(loaded: LoadedRegistry, manifest: Optional[PublishedManifest] = None) -> List[Problem]:
    """All cross-object checks (plus load-time problems). A published manifest
    enables drift checks: unbumped changes and version downgrades."""
    problems: List[Problem] = list(loaded.problems)
    objects, index, files, config = loaded.objects, loaded.index, loaded.files, loaded.config
    known_domains = set(config.domains)

    for obj in objects:
        file = files.get(obj.id)
        expected_prefix = ID_PREFIX_BY_TYPE[obj.type]
        if not obj.id.startswith(f"{expected_prefix}."):
            problems.append(problem("warning", "id-prefix", f"id '{obj.id}' should start with '{expected_prefix}.' for type '{obj.type}'", objectId=obj.id, file=file))

        if not (obj.owner or "").strip():
            if obj.status == "draft":
                problems.append(problem("warning", "owner-missing", "draft has no owner — assign a steward before approving", objectId=obj.id, file=file))
            else:
                problems.append(problem("error", "owner-required", f"owner is required to set status '{obj.status}' (only drafts may omit it)", objectId=obj.id, file=file))

        if known_domains and obj.domain not in known_domains:
            problems.append(problem("warning", "unknown-domain", f"domain '{obj.domain}' is not declared in registry.config.yaml", objectId=obj.id, file=file))

        for ref in obj.references:
            target = index.get(ref)
            if not target:
                problems.append(problem("error", "orphaned-ref", f"references unknown object '{ref}'", objectId=obj.id, file=file))
            elif target.status == "deprecated" and obj.status != "deprecated":
                problems.append(problem("warning", "deprecated-ref", f"references deprecated object '{ref}'", objectId=obj.id, file=file))

        if obj.kind and obj.kind not in KG_LAYERS:
            problems.append(problem("warning", "unknown-kind", f"kind '{obj.kind}' is not a standard KG layer ({', '.join(KG_LAYERS)})", objectId=obj.id, file=file))

        if obj.values:
            seen = set()
            for v in obj.values:
                if v.value in seen:
                    problems.append(problem("warning", "duplicate-value", f"value '{v.value}' appears more than once in the value set", objectId=obj.id, file=file))
                seen.add(v.value)

        if obj.type == "relationship":
            if not obj.relation:
                problems.append(problem("error", "relation-required", "relationship requires a 'relation' block (subject, object, cardinality)", objectId=obj.id, file=file))
            else:
                for role, ref in (("subject", obj.relation.subject), ("object", obj.relation.object)):
                    target = index.get(ref)
                    if not target:
                        problems.append(problem("error", "orphaned-ref", f"relation.{role} references unknown object '{ref}'", objectId=obj.id, file=file))
                    elif target.type != "entity":
                        problems.append(problem("warning", "relation-non-entity", f"relation.{role} '{ref}' is a {target.type}, not an entity", objectId=obj.id, file=file))

        dbx = obj.binding.databricks if obj.binding else None
        if dbx:
            if obj.type == "metric_view":
                if not dbx.source:
                    problems.append(problem("error", "binding-source-required", "metric_view databricks binding requires a 'source'", objectId=obj.id, file=file))
                members = [o for o in objects if o.binding and o.binding.databricks and o.binding.databricks.view == obj.id]
                if not members:
                    problems.append(problem("warning", "empty-metric-view", "metric_view has no member metrics referencing it", objectId=obj.id, file=file))
            elif obj.type == "metric":
                if not dbx.view:
                    problems.append(problem("error", "binding-view-required", "metric databricks binding requires a 'view' (parent metric_view id)", objectId=obj.id, file=file))
                else:
                    parent = index.get(dbx.view)
                    if not parent:
                        problems.append(problem("error", "orphaned-ref", f"binding.view references unknown metric_view '{dbx.view}'", objectId=obj.id, file=file))
                    elif parent.type != "metric_view":
                        problems.append(problem("error", "binding-view-type", f"binding.view '{dbx.view}' is not a metric_view", objectId=obj.id, file=file))
                if not (dbx.measure and dbx.measure.expr):
                    problems.append(problem("error", "binding-measure-required", "metric databricks binding requires a 'measure' with an expr", objectId=obj.id, file=file))

        if manifest is not None:
            prev = manifest["objects"].get(obj.id)
            if prev:
                cmp = compare_semver(obj.version, prev["version"])
                if cmp < 0:
                    problems.append(problem("error", "version-downgrade", f"version {obj.version} is lower than published {prev['version']}", objectId=obj.id, file=file))
                elif cmp == 0 and hash_object(obj) != prev["hash"]:
                    problems.append(problem("error", "unbumped-change", f"definition changed but version {obj.version} was not bumped", objectId=obj.id, file=file))

    return problems
