"""Programmatic authoring over a registry folder (packages/core/src/authoring.ts)."""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from ._compat import title_case, today
from .config import RegistryConfig, parse_registry_config
from .load import REGISTRY_CONFIG_FILE, LoadedRegistry, load_registry
from .paths import id_for, object_rel_path, slug_from_name
from .problems import Problem, has_errors
from .schema import ContextObject, safe_parse_context_object
from .serialize import stringify_object
from .validate import validate_registry
from .yamlio import parse_yaml, stringify_yaml

DOMAIN_RE = re.compile(r"^[a-z0-9_]+$")


@dataclass
class WrittenObject:
    id: str
    file: str
    object: ContextObject


@dataclass
class ValidationReport:
    ok: bool
    problems: List[Problem]


class Registry:
    """Build-time half of the "Redis" story (`registry serve` is the runtime half).
    Every write lands as a YAML file under `domains/`, exactly as `registry new`
    would create it."""

    def __init__(self, root: str):
        if not os.path.exists(os.path.join(root, REGISTRY_CONFIG_FILE)):
            raise ValueError(f"Not a registry: no {REGISTRY_CONFIG_FILE} in {root}")
        self.root = root

    @classmethod
    def open(cls, root: str) -> "Registry":
        return cls(root)

    @classmethod
    def init(cls, dir_: str, org: Optional[str] = None, domain: Optional[str] = None, force: bool = False) -> "Registry":
        """Create a new registry folder from the bundled template and open it."""
        from .scaffold import scaffold_registry

        return cls(scaffold_registry(dir_, org=org, domain=domain, force=force)["root"])

    def config(self) -> RegistryConfig:
        with open(os.path.join(self.root, REGISTRY_CONFIG_FILE), "r", encoding="utf-8") as fh:
            return parse_registry_config(parse_yaml(fh.read()) or {})

    def add_domain(self, domain: str) -> "Registry":
        if not DOMAIN_RE.match(domain):
            raise ValueError(f"invalid domain '{domain}' (use lowercase letters, digits, underscores)")
        path = os.path.join(self.root, REGISTRY_CONFIG_FILE)
        with open(path, "r", encoding="utf-8") as fh:
            doc = parse_yaml(fh.read()) or {}
        domains = set(doc.get("domains") or []) if isinstance(doc.get("domains"), list) else set()
        if domain not in domains:
            domains.add(domain)
            doc["domains"] = sorted(domains)
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(stringify_yaml(doc))
        return self

    addDomain = add_domain

    def load(self) -> LoadedRegistry:
        return load_registry(self.root)

    def list(self, type: Optional[str] = None, domain: Optional[str] = None) -> List[ContextObject]:  # noqa: A002
        return [o for o in self.load().objects if (not type or o.type == type) and (not domain or o.domain == domain)]

    def get(self, id_: str) -> Optional[ContextObject]:
        return self.load().index.get(id_)

    def path_for(self, type_: str, domain: str, slug: str) -> str:
        return object_rel_path(domain, type_, slug)

    pathFor = path_for

    def _resolve(self, spec: Dict[str, Any]) -> ContextObject:
        spec = dict(spec)
        name = spec.pop("name", None)
        if name:
            slug = slug_from_name(name)
        elif spec.get("id"):
            slug = ".".join(str(spec["id"]).split(".")[1:])
        else:
            slug = None
        if not slug:
            raise ValueError("add(): give `name` (snake_case) or a full `id`")
        id_ = spec.get("id") or id_for(spec["type"], slug)
        inp = {
            **spec,
            "id": id_,
            "label": spec.get("label") or title_case(slug),
            "version": spec.get("version") or "0.1.0",
            "effective_date": spec.get("effective_date") or today(),
            "status": spec.get("status") or "draft",
        }
        obj, issues = safe_parse_context_object(inp)
        if obj is None:
            why = "; ".join(f"{'.'.join(map(str, i['path'])) or '(root)'}: {i['message']}" for i in issues)
            raise ValueError(f"invalid object '{id_}': {why}")
        return obj

    def _write(self, obj: ContextObject) -> WrittenObject:
        file = object_rel_path(obj.domain, obj.type, ".".join(obj.id.split(".")[1:]))
        abs_path = os.path.join(self.root, file)
        os.makedirs(os.path.dirname(abs_path), exist_ok=True)
        with open(abs_path, "w", encoding="utf-8") as fh:
            fh.write(stringify_object(obj))
        return WrittenObject(id=obj.id, file=file, object=obj)

    def add(self, spec: Optional[Dict[str, Any]] = None, **kwargs: Any) -> WrittenObject:
        """Create a new object (spec dict or keyword fields). Raises if the id exists."""
        obj = self._resolve({**(spec or {}), **kwargs})
        if self.get(obj.id):
            raise ValueError(f"object '{obj.id}' already exists (use upsert to overwrite)")
        return self._write(obj)

    def upsert(self, spec: Optional[Dict[str, Any]] = None, **kwargs: Any) -> WrittenObject:
        obj = self._resolve({**(spec or {}), **kwargs})
        existing = self.load().files.get(obj.id)
        if existing:
            try:
                os.remove(os.path.join(self.root, existing))
            except FileNotFoundError:
                pass
        return self._write(obj)

    def remove(self, id_: str) -> bool:
        file = self.load().files.get(id_)
        if not file:
            return False
        try:
            os.remove(os.path.join(self.root, file))
        except FileNotFoundError:
            pass
        return True

    def validate(self) -> ValidationReport:
        problems = validate_registry(self.load())
        return ValidationReport(ok=not has_errors(problems), problems=problems)

    def serve(self, **opts: Any):
        """Start the context engine over this registry (same as `registry serve`)."""
        from .serve import start_serve

        return start_serve(self.root, **opts)
