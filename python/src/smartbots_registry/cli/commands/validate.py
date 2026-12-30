from __future__ import annotations

from ...problems import count_by_severity, has_errors
from ...validate import validate_registry
from ..context import load_context
from ..errors import EXIT
from ..output import GlobalOpts, line, pc, print_json, severity_color


def cmd_validate(opts: GlobalOpts) -> int:
    ctx = load_context(opts)
    problems = validate_registry(ctx.loaded, ctx.manifest)
    if opts.domain:
        problems = [p for p in problems if not p.get("objectId") or (ctx.loaded.index.get(p["objectId"]) and ctx.loaded.index[p["objectId"]].domain == opts.domain)]
    counts = count_by_severity(problems)
    if opts.json:
        print_json({"ok": counts["errors"] == 0, **counts, "problems": problems})
        return EXIT.content if has_errors(problems) else EXIT.ok
    for p in problems:
        tag = severity_color(p["severity"])(p["severity"].upper())
        where = pc.dim(f" ({p['file']})") if p.get("file") else ""
        line(f"{tag} {p['code']}: {p['message']}{where}")
    if not problems:
        line(pc.green(f"✓ {len(ctx.loaded.objects)} objects valid"))
    else:
        line("")
        line(f"{counts['errors']} error(s), {counts['warnings']} warning(s)")
    return EXIT.content if has_errors(problems) else EXIT.ok
