from __future__ import annotations

from ...plan import has_changes, plan
from ..context import load_context
from ..errors import EXIT
from ..output import GlobalOpts, line, pc, print_json


def _sign(c: dict) -> str:
    if c["level"] == "new":
        return pc.green("+")
    if c["level"] == "removed":
        return pc.red("-")
    return pc.yellow("~")


def _describe(c: dict) -> str:
    rng = f"{c['from']} → {c['to']}" if c["from"] and c["to"] else (c["to"] or c["from"] or "")
    level = pc.red(f"({c['level']}, breaking)") if c["breaking"] else pc.dim(f"({c['level']})")
    return f"{_sign(c)} {c['id']}  {rng} {level}"


def cmd_plan(opts: GlobalOpts) -> int:
    ctx = load_context(opts)
    result = plan(ctx.loaded, ctx.manifest)
    if opts.json:
        print_json(result)
        return EXIT.ok
    if not has_changes(result):
        line(pc.dim("No changes to publish. Working tree matches the published manifest."))
        return EXIT.ok
    for c in [*result["added"], *result["changed"], *result["removed"]]:
        line(_describe(c))
    line("")
    if result["affectedObjects"]:
        line(f"Affected objects: {', '.join(result['affectedObjects'])}")
    if result["affectedPlatforms"]:
        line(f"Affected platforms: {', '.join(result['affectedPlatforms'])}")
    total = len(result["added"]) + len(result["changed"]) + len(result["removed"])
    line("")
    line(f"{total} change(s) · {result['breakingCount']} breaking · run `registry publish` to apply")
    if result["breakingCount"] > 0:
        line(pc.yellow("Breaking changes require steward + platform-owner approval before merge."))
    return EXIT.ok
