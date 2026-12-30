from __future__ import annotations

import os
from typing import Any, Dict, List, Optional

from ..load import load_registry
from ..manifest import load_manifest
from ..paths import object_rel_path, slug_from_name
from ..problems import Problem, problem
from ..schema import ContextObject, safe_parse_context_object
from ..serialize import stringify_object
from ..validate import validate_registry


def object_path(obj: ContextObject) -> str:
    return object_rel_path(obj.domain, obj.type, slug_from_name(obj.id))


def write_object(root: str, obj: ContextObject) -> str:
    rel = object_path(obj)
    abs_path = os.path.join(root, rel)
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    with open(abs_path, "w", encoding="utf-8") as fh:
        fh.write(stringify_object(obj))
    return rel


def delete_object(root: str, obj: ContextObject) -> Optional[str]:
    rel = object_path(obj)
    abs_path = os.path.join(root, rel)
    if not os.path.exists(abs_path):
        return None
    os.remove(abs_path)
    return rel


def validate_candidate(root: str, raw: Any, is_new: bool = False) -> Dict[str, Any]:
    """Schema (shape) check, then cross-object integrity by splicing the candidate
    into the current registry. `object` is None when the shape is invalid."""
    obj, issues = safe_parse_context_object(raw)
    if obj is None:
        problems: List[Problem] = [problem("error", "schema", f"{'.'.join(map(str, i['path'])) or '(root)'}: {i['message']}") for i in issues]
        return {"object": None, "problems": problems}
    loaded = load_registry(root)
    if is_new and obj.id in loaded.index:
        return {"object": None, "problems": [problem("error", "duplicate-id", f"object '{obj.id}' already exists", objectId=obj.id)]}
    objects = [o for o in loaded.objects if o.id != obj.id]
    objects.append(obj)
    spliced = loaded.copy_with(objects)
    problems = [p for p in validate_registry(spliced, load_manifest(root)) if p.get("objectId") == obj.id]
    return {"object": obj, "problems": problems}
