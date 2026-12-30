from __future__ import annotations

import os
from typing import Optional

from ...scaffold import scaffold_registry
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json


def cmd_init(opts: GlobalOpts, dir_: str, org: Optional[str] = None, force: bool = False) -> int:
    try:
        r = scaffold_registry(dir_, org=org, domain=opts.domain, force=force)
    except Exception as e:  # noqa: BLE001
        raise CliError(str(e).replace("use force", "re-run with --force"), EXIT.config) from None
    if opts.json:
        print_json({"created": r["root"], "org": r["org"], "package": r["package"], "domains": r["domains"], "files": r["files"]})
        return EXIT.ok
    shown = os.path.relpath(r["root"], os.getcwd()) or "."
    domain = opts.domain or "hr"
    line(pc.green(f'\n✓ Created registry "{r["org"]}" in {r["root"]}') + pc.dim(f"  ({r['files']} files)"))
    line("")
    line("Next steps:")
    line(pc.bold(f"  cd {shown}"))
    line("  registry doctor                                check config + adapters")
    if not opts.domain:
        line(f"  edit registry.config.yaml → domains: [{domain}]   declare a domain first")
    line(f"  registry new term active_employee --domain {domain}  author your first definition")
    line("  registry serve                                 start the context engine on http://127.0.0.1:7000")
    line("")
    return EXIT.ok
