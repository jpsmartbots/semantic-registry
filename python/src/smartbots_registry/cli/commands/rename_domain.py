from __future__ import annotations

import os
import re
import shutil

from ...paths import object_rel_path, slug_from_name
from ...serialize import stringify_object
from ...yamlio import parse_yaml, stringify_yaml
from ..context import load_context
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json

DOMAIN_RE = re.compile(r"^[a-z0-9_]+$")


def _update_config_domains(root: str, old: str, new: str) -> None:
    path = os.path.join(root, "registry.config.yaml")
    if not os.path.exists(path):
        return
    doc = parse_yaml(open(path, encoding="utf-8").read()) or {}
    domains = set(doc.get("domains") if isinstance(doc.get("domains"), list) else [])
    domains.discard(old)
    domains.add(new)
    doc["domains"] = sorted(domains)
    open(path, "w", encoding="utf-8").write(stringify_yaml(doc))


def cmd_rename_domain(opts: GlobalOpts, old: str, new: str) -> int:
    if old == new:
        raise CliError("old and new domain are the same", EXIT.config)
    if not DOMAIN_RE.match(new):
        raise CliError(f"invalid domain '{new}' (use lowercase letters, digits, underscores)", EXIT.config)
    ctx = load_context(opts)
    objs = [o for o in ctx.loaded.objects if o.domain == old]
    if not objs:
        raise CliError(f"no objects found in domain '{old}'", EXIT.config)
    moved = []
    for o in objs:
        old_rel = ctx.loaded.files.get(o.id)
        new_rel = object_rel_path(new, o.type, slug_from_name(o.id))
        abs_path = os.path.join(ctx.root, new_rel)
        os.makedirs(os.path.dirname(abs_path), exist_ok=True)
        open(abs_path, "w", encoding="utf-8").write(stringify_object(o.with_changes(domain=new)))
        if old_rel and old_rel != new_rel:
            try:
                os.remove(os.path.join(ctx.root, old_rel))
            except FileNotFoundError:
                pass
        moved.append(f"{old_rel} → {new_rel}")
    shutil.rmtree(os.path.join(ctx.root, "domains", old), ignore_errors=True)
    _update_config_domains(ctx.root, old, new)
    if opts.json:
        print_json({"from": old, "to": new, "count": len(objs), "moved": moved})
        return EXIT.ok
    for m in moved:
        line(f"{pc.green('moved')} {m}")
    line("")
    line(f"renamed domain '{old}' → '{new}' ({len(objs)} object(s)). Run `registry validate`.")
    return EXIT.ok
