from __future__ import annotations

from ...graph import build_dependency_graph
from ..context import load_context
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json


def cmd_show(opts: GlobalOpts, id_: str) -> int:
    loaded = load_context(opts).loaded
    obj = loaded.index.get(id_)
    if not obj:
        raise CliError(f"Object '{id_}' not found", EXIT.config)
    graph = build_dependency_graph(loaded.objects)
    references = sorted(graph.forward.get(id_, ()))
    referenced_by = sorted(graph.reverse.get(id_, ()))
    if opts.json:
        print_json({**obj.to_dict(), "_references": references, "_referenced_by": referenced_by})
        return EXIT.ok
    line(f"{pc.bold(obj.label)}  {pc.dim(obj.id)}")
    line(f"{obj.type} · v{obj.version} · {obj.status} · owner: {obj.owner} · domain: {obj.domain}")
    line("")
    line(obj.definition)
    if obj.counter_examples:
        line("")
        line(pc.bold("Included / excluded:"))
        for c in obj.counter_examples:
            line(f"  - {c}")
    if obj.synonyms:
        line(f"\nSynonyms: {', '.join(obj.synonyms)}")
    if obj.target_platforms:
        line(f"Targets: {', '.join(obj.target_platforms)}")
    line("")
    line(f"References: {', '.join(references) if references else pc.dim('(none)')}")
    line(f"Referenced by: {', '.join(referenced_by) if referenced_by else pc.dim('(none)')}")
    return EXIT.ok
