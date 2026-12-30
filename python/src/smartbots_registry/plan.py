from __future__ import annotations

from typing import List, Optional, TypedDict

from .graph import affected_by, build_dependency_graph
from .hash import hash_object
from .load import LoadedRegistry
from .manifest import PublishedManifest, empty_manifest
from .schema import ContextObject
from .version import ChangeLevel, classify_version_change, is_breaking


class ChangeEntry(TypedDict):
    id: str
    from_: Optional[str]
    to: Optional[str]
    level: ChangeLevel
    breaking: bool


class PlanResult(TypedDict):
    added: List[dict]
    changed: List[dict]
    removed: List[dict]
    affectedObjects: List[str]
    affectedPlatforms: List[str]
    breakingCount: int


def _entry(id_: str, from_: Optional[str], to: Optional[str], level: ChangeLevel) -> dict:
    return {"id": id_, "from": from_, "to": to, "level": level, "breaking": is_breaking(level)}


def plan(loaded: LoadedRegistry, manifest: Optional[PublishedManifest] = None) -> PlanResult:
    """Diff the working registry against the published manifest."""
    prev = manifest if manifest is not None else empty_manifest()
    by_id = {o.id: o for o in loaded.objects}
    added: List[dict] = []
    changed: List[dict] = []
    removed: List[dict] = []

    for obj in loaded.objects:
        prior = prev["objects"].get(obj.id)
        if not prior:
            added.append(_entry(obj.id, None, obj.version, "new"))
            continue
        version_changed = prior["version"] != obj.version
        meaning_changed = prior["hash"] != hash_object(obj)
        if not version_changed and not meaning_changed:
            continue
        level: ChangeLevel = classify_version_change(prior["version"], obj.version) if version_changed else "minor"
        changed.append(_entry(obj.id, prior["version"], obj.version, level))

    for id_ in prev["objects"].keys():
        if id_ not in by_id:
            removed.append(_entry(id_, prev["objects"][id_]["version"], None, "removed"))

    changed_ids = [c["id"] for c in [*added, *changed, *removed]]
    graph = build_dependency_graph(loaded.objects)
    affected = affected_by(graph, changed_ids)

    platforms = set()
    for id_ in [*(c["id"] for c in added), *(c["id"] for c in changed), *affected]:
        obj = by_id.get(id_)
        if obj:
            platforms.update(obj.target_platforms)

    breaking_count = sum(1 for c in [*added, *changed, *removed] if c["breaking"])
    return {
        "added": added,
        "changed": changed,
        "removed": removed,
        "affectedObjects": sorted(affected),
        "affectedPlatforms": sorted(platforms),
        "breakingCount": breaking_count,
    }


def has_changes(result: PlanResult) -> bool:
    return len(result["added"]) + len(result["changed"]) + len(result["removed"]) > 0


def objects_to_publish(loaded: LoadedRegistry) -> List[ContextObject]:
    return loaded.objects
