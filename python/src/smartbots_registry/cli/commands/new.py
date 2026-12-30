from __future__ import annotations

import os

from ..._compat import title_case, today
from ...paths import id_for, object_rel_path, resolve_type as resolve_type_core, slug_from_name
from ...schema import OBJECT_TYPES
from ..context import resolve_root
from ..errors import EXIT, CliError
from ..output import GlobalOpts, line, pc, print_json


def _resolve_type(value: str) -> str:
    t = resolve_type_core(value)
    if not t:
        raise CliError(f"Unknown type '{value}'. Use one of: {', '.join(OBJECT_TYPES)} (or their id prefixes).", EXIT.config)
    return t


def template(id_: str, type_: str, label: str, domain: str) -> str:
    lines = [
        f"id: {id_}",
        f"type: {type_}",
        f"label: {label}",
        "definition: TODO — the authoritative definition, in business language.",
        f"domain: {domain}",
        "owner: TODO — the accountable steward (team or person).",
        "version: 0.1.0",
        f'effective_date: "{today()}"',
        "status: draft",
    ]
    if type_ in ("entity", "relationship"):
        lines.append("kind: factual   # KG layer: temporal | factual | process | authority | decision | risk")
    lines += [
        "synonyms: []",
        "counter_examples:",
        "  - TODO — what is explicitly EXCLUDED (the load-bearing distinction).",
        "entities: []",
        "references: []",
        "target_platforms: []",
        "source_mappings: []",
    ]
    if type_ == "relationship":
        lines += [
            "relation:",
            "  subject: entity.TODO   # the source entity id",
            "  object: entity.TODO    # the target entity id",
            "  cardinality: many_to_one   # one_to_one | one_to_many | many_to_one | many_to_many",
        ]
    lines.append("")
    return "\n".join(lines)


def cmd_new(opts: GlobalOpts, type_input: str, name: str) -> int:
    if not opts.domain:
        raise CliError("--domain is required for `new`", EXIT.config)
    type_ = _resolve_type(type_input)
    slug = slug_from_name(name)
    id_ = id_for(type_, slug)
    root = resolve_root(opts)
    rel = object_rel_path(opts.domain, type_, slug)
    abs_path = os.path.join(root, rel)
    if os.path.exists(abs_path):
        raise CliError(f"File already exists: {rel}", EXIT.config)
    os.makedirs(os.path.dirname(abs_path), exist_ok=True)
    with open(abs_path, "w", encoding="utf-8") as fh:
        fh.write(template(id_, type_, title_case(slug), opts.domain))
    if opts.json:
        print_json({"created": rel, "id": id_, "type": type_})
    else:
        line(f"{pc.green('created')} {rel}")
        line(f"  id: {pc.bold(id_)}  ·  fill in the TODOs, then `registry validate`.")
    return EXIT.ok
