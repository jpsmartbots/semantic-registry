"""smartbots-registry — the SmartBots semantic context registry in Python.

  build time   `Registry`        create a registry folder and write governed objects
  run time     `registry serve`  the context engine (CLI, or `Registry.serve()`)
  run time     `ContextClient`   look context up from an agent or any program
"""
from .schema import *  # noqa: F401,F403
from .schema import __all__ as _schema_all
from .config import SCHEMA_VERSION, AdapterEntry, AdaptersConfig, Governance, RegistryConfig, parse_adapters_config, parse_registry_config
from .paths import FOLDER_BY_TYPE, id_for, object_rel_path, resolve_type, slug_from_name
from .serialize import stringify_object
from .adapter import Adapter, Artifact, GenerateContext
from .problems import Problem, count_by_severity, has_errors
from .hash import hash_object, stable_stringify
from .version import classify_version_change, compare_semver, is_breaking, parse_semver
from .manifest import MANIFEST_PATH, PublishedManifest, build_manifest, empty_manifest, load_manifest, write_manifest
from .load import ADAPTERS_CONFIG_FILE, DOMAINS_DIR, REGISTRY_CONFIG_FILE, LoadedRegistry, find_registry_root, load_registry
from .graph import DependencyGraph, affected_by, build_dependency_graph
from .validate import validate_registry
from .plan import PlanResult, has_changes, objects_to_publish, plan
from .test_runner import GoldenCase, parse_golden_suite, run_golden
from .authoring import Registry, ValidationReport, WrittenObject
from .scaffold import scaffold_registry
from .client import AsyncContextClient, ContextClient, ContextServerError

__version__ = "0.1.0"

__all__ = [
    *_schema_all,
    "SCHEMA_VERSION", "AdapterEntry", "AdaptersConfig", "Governance", "RegistryConfig", "parse_adapters_config", "parse_registry_config",
    "FOLDER_BY_TYPE", "id_for", "object_rel_path", "resolve_type", "slug_from_name",
    "stringify_object", "Adapter", "Artifact", "GenerateContext",
    "Problem", "count_by_severity", "has_errors", "hash_object", "stable_stringify",
    "classify_version_change", "compare_semver", "is_breaking", "parse_semver",
    "MANIFEST_PATH", "PublishedManifest", "build_manifest", "empty_manifest", "load_manifest", "write_manifest",
    "ADAPTERS_CONFIG_FILE", "DOMAINS_DIR", "REGISTRY_CONFIG_FILE", "LoadedRegistry", "find_registry_root", "load_registry",
    "DependencyGraph", "affected_by", "build_dependency_graph", "validate_registry",
    "PlanResult", "has_changes", "objects_to_publish", "plan",
    "GoldenCase", "parse_golden_suite", "run_golden",
    "Registry", "ValidationReport", "WrittenObject", "scaffold_registry",
    "AsyncContextClient", "ContextClient", "ContextServerError", "__version__",
]
