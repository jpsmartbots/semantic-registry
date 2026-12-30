from __future__ import annotations

import json
import os
from typing import Dict, List, TypedDict

from ._compat import iso_now
from .config import SCHEMA_VERSION
from .hash import hash_object
from .schema import ContextObject

MANIFEST_PATH = os.path.join(".smartbots", "published.json")


class ManifestEntry(TypedDict):
    version: str
    hash: str


class PublishedManifest(TypedDict):
    schema_version: int
    published_at: str
    objects: Dict[str, ManifestEntry]


def empty_manifest() -> PublishedManifest:
    return {"schema_version": SCHEMA_VERSION, "published_at": "", "objects": {}}


def load_manifest(root: str) -> PublishedManifest:
    p = os.path.join(root, MANIFEST_PATH)
    if not os.path.exists(p):
        return empty_manifest()
    try:
        with open(p, "r", encoding="utf-8") as fh:
            parsed = json.load(fh)
        out: PublishedManifest = {**empty_manifest(), **parsed}  # type: ignore[typeddict-item]
        out["objects"] = parsed.get("objects") or {}
        return out
    except Exception:  # noqa: BLE001
        return empty_manifest()


def build_manifest(objects: List[ContextObject]) -> PublishedManifest:
    entries: Dict[str, ManifestEntry] = {}
    for obj in objects:
        entries[obj.id] = {"version": obj.version, "hash": hash_object(obj)}
    return {"schema_version": SCHEMA_VERSION, "published_at": iso_now(), "objects": entries}


def write_manifest(root: str, manifest: PublishedManifest) -> None:
    p = os.path.join(root, MANIFEST_PATH)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
