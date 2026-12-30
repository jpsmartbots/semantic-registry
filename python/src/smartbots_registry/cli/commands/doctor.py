from __future__ import annotations

from ...config import SCHEMA_VERSION
from ...validate import validate_registry
from ..context import ADAPTERS, load_context
from ..errors import EXIT
from ..output import GlobalOpts, line, pc, print_json


def cmd_doctor(opts: GlobalOpts) -> int:
    ctx = load_context(opts)
    checks = []
    config_ok = not any(p["code"] == "config" for p in ctx.loaded.problems)
    checks.append({"name": "config", "ok": config_ok, "detail": f"org '{ctx.loaded.config.org}', {len(ctx.loaded.objects)} objects" if config_ok else "registry.config.yaml invalid"})
    schema_ok = ctx.loaded.config.schema_version == SCHEMA_VERSION
    checks.append({"name": "schema version", "ok": schema_ok, "detail": f"config={ctx.loaded.config.schema_version}, framework={SCHEMA_VERSION}"})
    enabled = [n for n, v in ctx.loaded.adapters.adapters.items() if v.enabled]
    missing = [n for n in enabled if n not in ADAPTERS]
    adapters_ok = bool(enabled) and not missing
    detail = "no adapters enabled" if not enabled else (f"no implementation for: {', '.join(missing)}" if missing else f"enabled: {', '.join(enabled)}")
    checks.append({"name": "adapters", "ok": adapters_ok, "detail": detail})
    problems = validate_registry(ctx.loaded, ctx.manifest)
    orphans = [p for p in problems if p["code"] == "orphaned-ref"]
    checks.append({"name": "references", "ok": not orphans, "detail": "all references resolve" if not orphans else f"{len(orphans)} orphaned reference(s)"})
    all_ok = all(c["ok"] for c in checks)
    if opts.json:
        print_json({"ok": all_ok, "checks": checks})
        return EXIT.ok if all_ok else EXIT.config
    for c in checks:
        mark = pc.green("✓") if c["ok"] else pc.red("✗")
        line(f"{mark} {c['name'].ljust(16)} {pc.dim(c['detail'])}")
    return EXIT.ok if all_ok else EXIT.config
