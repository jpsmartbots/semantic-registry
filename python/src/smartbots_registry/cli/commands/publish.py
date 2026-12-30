from __future__ import annotations

import os

from ...adapter import GenerateContext
from ...manifest import build_manifest, write_manifest
from ...problems import has_errors
from ...validate import validate_registry
from ..context import load_context, selected_adapters
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json

DIST_DIR = "dist"


def cmd_publish(opts: GlobalOpts) -> int:
    ctx = load_context(opts)
    if has_errors(validate_registry(ctx.loaded, ctx.manifest)):
        raise CliError("Registry has validation errors — fix them (`registry validate`) before publishing.", EXIT.content)
    adapters = selected_adapters(ctx, opts)
    if not adapters:
        raise CliError("No adapters enabled in adapters.config.yaml", EXIT.config)
    summary = []
    for adapter in adapters:
        entry = ctx.loaded.adapters.adapters.get(adapter.name)
        options = entry.options if entry else {}
        artifacts = adapter.generate(ctx.loaded.objects, GenerateContext(config=ctx.loaded.config, options=options))
        files = []
        for a in artifacts:
            rel = os.path.join(DIST_DIR, adapter.name, a.path)
            files.append(rel)
            if not opts.dry_run:
                abs_path = os.path.join(ctx.root, rel)
                os.makedirs(os.path.dirname(abs_path), exist_ok=True)
                with open(abs_path, "w", encoding="utf-8") as fh:
                    fh.write(a.content)
        summary.append({"target": adapter.name, "files": files})
    if not opts.dry_run:
        write_manifest(ctx.root, build_manifest(ctx.loaded.objects))
    if opts.json:
        print_json({"published": not opts.dry_run, "dryRun": bool(opts.dry_run), "targets": summary})
        return EXIT.ok
    verb = pc.yellow("would write") if opts.dry_run else pc.green("wrote")
    for t in summary:
        line(pc.bold(t["target"]))
        for f in t["files"]:
            line(f"  {verb} {f}")
    line("")
    count = sum(len(t["files"]) for t in summary)
    line(pc.dim(f"dry run — {count} artifact(s) would be written, manifest unchanged") if opts.dry_run else f"published {count} artifact(s); manifest updated")
    return EXIT.ok
