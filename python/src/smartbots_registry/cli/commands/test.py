from __future__ import annotations

import os
import re
from typing import Dict, List, Optional

from ...adapter import GenerateContext
from ...test_runner import GoldenCase, parse_golden_suite, run_golden
from ...yamlio import read_yaml_file
from ..context import ADAPTERS, CliContext, load_context
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json

GOLDEN_DIR = os.path.join("tests", "golden")


def _find_golden_files(root: str) -> List[str]:
    d = os.path.join(root, GOLDEN_DIR)
    if not os.path.exists(d):
        return []
    out: List[str] = []
    for dirpath, _dirs, files in os.walk(d):
        for f in files:
            if re.search(r"\.ya?ml$", f):
                out.append(os.path.join(dirpath, f))
    return sorted(out)


def _build_corpus(ctx: CliContext) -> Optional[Dict[str, str]]:
    artifacts = ADAPTERS["claude"].generate(ctx.loaded.objects, GenerateContext(config=ctx.loaded.config, options={}))
    by_domain = {a.path[: -len(".context.md")]: a.content for a in artifacts if a.path.endswith(".context.md")}
    by_id = {o.id: by_domain[o.domain] for o in ctx.loaded.objects if o.domain in by_domain}
    return by_id or None


def cmd_test(opts: GlobalOpts) -> int:
    ctx = load_context(opts)
    cases: List[GoldenCase] = []
    for f in _find_golden_files(ctx.root):
        try:
            cases.extend(parse_golden_suite(read_yaml_file(f)))
        except Exception as e:  # noqa: BLE001
            raise CliError(f"Invalid golden file {f}: {e}", EXIT.config) from None
    results = run_golden(ctx.loaded, cases, corpus_by_id=_build_corpus(ctx))
    if opts.domain:
        results = [r for r in results if ctx.loaded.index.get(r["object"]) and ctx.loaded.index[r["object"]].domain == opts.domain]
    failed = [r for r in results if not r["passed"]]
    if opts.json:
        print_json({"ok": not failed, "total": len(results), "failed": len(failed), "results": results})
        return EXIT.content if failed else EXIT.ok
    if not results:
        line(pc.dim("No golden cases found under tests/golden/."))
        return EXIT.ok
    for r in results:
        mark = pc.green("PASS") if r["passed"] else pc.red("FAIL")
        tag = pc.dim("[" + r["object"] + "]")
        line(f"{mark} {r['question']} {tag}")
        for f in r["failures"]:
            line(f"     {pc.red('·')} {f}")
    line("")
    line(f"{len(results) - len(failed)}/{len(results)} passed")
    return EXIT.content if failed else EXIT.ok
