from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Dict, List, Optional

from ..adapters import ADAPTERS
from ..load import REGISTRY_CONFIG_FILE, LoadedRegistry, find_registry_root, load_registry
from ..manifest import PublishedManifest, load_manifest
from .errors import EXIT, CliError
from .output import GlobalOpts

__all__ = ["ADAPTERS", "CliContext", "resolve_root", "load_context", "selected_adapters"]


@dataclass
class CliContext:
    root: str
    loaded: LoadedRegistry
    manifest: PublishedManifest


def resolve_root(opts: GlobalOpts, cwd: Optional[str] = None) -> str:
    cwd = cwd or os.getcwd()
    if opts.config:
        d = opts.config if os.path.isabs(opts.config) else os.path.abspath(os.path.join(cwd, opts.config))
        if not os.path.exists(os.path.join(d, REGISTRY_CONFIG_FILE)):
            raise CliError(f"No {REGISTRY_CONFIG_FILE} found in {d}", EXIT.config)
        return d
    root = find_registry_root(cwd)
    if not root:
        raise CliError(f"Not inside a registry. No {REGISTRY_CONFIG_FILE} found in this or any parent directory.", EXIT.config)
    return root


def load_context(opts: GlobalOpts, cwd: Optional[str] = None) -> CliContext:
    root = resolve_root(opts, cwd)
    return CliContext(root=root, loaded=load_registry(root), manifest=load_manifest(root))


def selected_adapters(ctx: CliContext, opts: GlobalOpts) -> List:
    configured = ctx.loaded.adapters.adapters
    names = [n for n, e in configured.items() if e.enabled]
    chosen = [n for n in names if n == opts.target] if opts.target else names
    if opts.target and opts.target not in chosen:
        raise CliError(f"Adapter '{opts.target}' is not enabled in adapters.config.yaml", EXIT.config)
    adapters = []
    for name in chosen:
        adapter = ADAPTERS.get(name)
        if not adapter:
            raise CliError(f"Unknown adapter '{name}' (no built-in implementation)", EXIT.config)
        adapters.append(adapter)
    return adapters
