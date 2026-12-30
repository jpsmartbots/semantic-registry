from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from typing import Dict, List, Optional

from ._compat import locale_key
from .config import AdaptersConfig, RegistryConfig, parse_adapters_config, parse_registry_config
from .problems import Problem, problem
from .schema import ContextObject, SchemaError, safe_parse_context_object
from .yamlio import read_yaml_file

REGISTRY_CONFIG_FILE = "registry.config.yaml"
ADAPTERS_CONFIG_FILE = "adapters.config.yaml"
DOMAINS_DIR = "domains"

_YAML_RE = re.compile(r"\.ya?ml$")


@dataclass
class LoadedRegistry:
    root: str
    config: RegistryConfig
    adapters: AdaptersConfig
    objects: List[ContextObject]
    index: Dict[str, ContextObject]
    files: Dict[str, str]
    problems: List[Problem] = field(default_factory=list)

    def copy_with(self, objects: List[ContextObject]) -> "LoadedRegistry":
        return LoadedRegistry(
            root=self.root,
            config=self.config,
            adapters=self.adapters,
            objects=objects,
            index={o.id: o for o in objects},
            files=dict(self.files),
            problems=list(self.problems),
        )


def find_registry_root(start_dir: str) -> Optional[str]:
    """Walk up from `start_dir` looking for a registry root (contains the config file)."""
    d = os.path.abspath(start_dir)
    while True:
        if os.path.exists(os.path.join(d, REGISTRY_CONFIG_FILE)):
            return d
        parent = os.path.dirname(d)
        if parent == d:
            return None
        d = parent


def _walk_yaml_files(d: str) -> List[str]:
    if not os.path.exists(d):
        return []
    out: List[str] = []
    for entry in sorted(os.listdir(d)):
        full = os.path.join(d, entry)
        if os.path.isdir(full):
            out.extend(_walk_yaml_files(full))
        elif _YAML_RE.search(entry):
            out.append(full)
    return out


def describe_error(err: BaseException) -> str:
    return str(err)


def load_registry(root: str) -> LoadedRegistry:
    """Load a registry from its root. Returns partial results plus load-time
    problems rather than raising. Config errors are fatal (no objects); per-file
    errors skip that file."""
    problems: List[Problem] = []
    objects: List[ContextObject] = []
    index: Dict[str, ContextObject] = {}
    files: Dict[str, str] = {}

    try:
        config = parse_registry_config(read_yaml_file(os.path.join(root, REGISTRY_CONFIG_FILE)))
    except Exception as err:  # noqa: BLE001
        problems.append(problem("error", "config", f"Invalid {REGISTRY_CONFIG_FILE}: {describe_error(err)}", file=REGISTRY_CONFIG_FILE))
        config = parse_registry_config({"org": "unknown"})
        return LoadedRegistry(root, config, AdaptersConfig(), objects, index, files, problems)

    adapters = AdaptersConfig()
    adapters_path = os.path.join(root, ADAPTERS_CONFIG_FILE)
    if os.path.exists(adapters_path):
        try:
            adapters = parse_adapters_config(read_yaml_file(adapters_path))
        except Exception as err:  # noqa: BLE001
            problems.append(problem("error", "config", f"Invalid {ADAPTERS_CONFIG_FILE}: {describe_error(err)}", file=ADAPTERS_CONFIG_FILE))

    for abs_path in _walk_yaml_files(os.path.join(root, DOMAINS_DIR)):
        rel = os.path.relpath(abs_path, root)
        try:
            raw = read_yaml_file(abs_path)
        except Exception as err:  # noqa: BLE001
            problems.append(problem("error", "yaml", describe_error(err), file=rel))
            continue
        obj, issues = safe_parse_context_object(raw)
        if obj is None:
            for issue in issues:
                path = ".".join(str(p) for p in issue["path"]) or "(root)"
                problems.append(problem("error", "schema", f"{path}: {issue['message']}", file=rel))
            continue
        if obj.id in index:
            problems.append(
                problem("error", "duplicate-id", f"Duplicate id '{obj.id}' (also in {files.get(obj.id)})", objectId=obj.id, file=rel)
            )
            continue
        objects.append(obj)
        index[obj.id] = obj
        files[obj.id] = rel

    objects.sort(key=lambda o: locale_key(o.id))
    return LoadedRegistry(root, config, adapters, objects, index, files, problems)


__all__ = [
    "REGISTRY_CONFIG_FILE",
    "ADAPTERS_CONFIG_FILE",
    "DOMAINS_DIR",
    "LoadedRegistry",
    "find_registry_root",
    "load_registry",
    "SchemaError",
]
