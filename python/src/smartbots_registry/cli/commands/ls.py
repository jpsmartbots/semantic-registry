from __future__ import annotations

from typing import Optional

from ..context import load_context
from ..errors import EXIT
from ..output import GlobalOpts, line, print_json, table


def cmd_ls(opts: GlobalOpts, type_: Optional[str] = None) -> int:
    loaded = load_context(opts).loaded
    objects = loaded.objects
    if opts.domain:
        objects = [o for o in objects if o.domain == opts.domain]
    if type_:
        objects = [o for o in objects if o.type == type_]
    if opts.json:
        print_json([{"id": o.id, "type": o.type, "version": o.version, "owner": o.owner, "status": o.status, "domain": o.domain} for o in objects])
        return EXIT.ok
    if not objects:
        line("No context objects found.")
        return EXIT.ok
    line(table(["ID", "TYPE", "VERSION", "STATUS", "OWNER"], [[o.id, o.type, o.version, o.status, o.owner] for o in objects]))
    return EXIT.ok
