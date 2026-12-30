"""YAML 1.2 *core schema* reading/writing, matching the `yaml` npm package used
by the TypeScript implementation: no timestamps (dates stay strings), booleans
are only true/false, and `yes`/`no`/`on`/`off` are plain strings."""
from __future__ import annotations

import re
from typing import Any

import yaml

_CORE_BOOL = re.compile(r"^(?:true|True|TRUE|false|False|FALSE)$")
_CORE_NULL = re.compile(r"^(?:~|null|Null|NULL|)$")
_CORE_INT = re.compile(r"^(?:[-+]?[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+)$")
_CORE_FLOAT = re.compile(
    r"^(?:[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$"
)


class CoreLoader(yaml.SafeLoader):
    """SafeLoader with YAML 1.2 core-schema implicit resolvers only."""


class CoreDumper(yaml.SafeDumper):
    """SafeDumper with the same resolvers, so a date-like string is not quoted and
    `yes`/`no` are, as the yaml npm package does. Sequences nest under their key
    (`synonyms:\n  - a`)."""

    def increase_indent(self, flow=False, indentless=False):  # noqa: ANN001
        return super().increase_indent(flow, False)


def _install_core_resolvers(cls: type) -> None:
    cls.yaml_implicit_resolvers = {}
    cls.add_implicit_resolver("tag:yaml.org,2002:bool", _CORE_BOOL, list("tTfF"))
    cls.add_implicit_resolver("tag:yaml.org,2002:null", _CORE_NULL, ["~", "n", "N", ""])
    cls.add_implicit_resolver("tag:yaml.org,2002:int", _CORE_INT, list("-+0123456789"))
    cls.add_implicit_resolver("tag:yaml.org,2002:float", _CORE_FLOAT, list("-+0123456789."))
    cls.add_implicit_resolver("tag:yaml.org,2002:merge", re.compile(r"^(?:<<)$"), ["<"])


_install_core_resolvers(CoreLoader)
_install_core_resolvers(CoreDumper)


def _construct_int(loader: yaml.SafeLoader, node: yaml.Node) -> int:
    value = loader.construct_scalar(node).replace("_", "")
    if value.startswith(("0o", "0x")):
        return int(value, 0)
    return int(value, 10)


CoreLoader.add_constructor("tag:yaml.org,2002:int", _construct_int)


def _represent_str(dumper: yaml.SafeDumper, data: str) -> yaml.Node:
    style = "|" if "\n" in data else None
    return dumper.represent_scalar("tag:yaml.org,2002:str", data, style=style)


CoreDumper.add_representer(str, _represent_str)


def parse_yaml(text: str) -> Any:
    """`parse(text)` from the yaml package: a single document (None when empty)."""
    return yaml.load(text, Loader=CoreLoader)


def stringify_yaml(value: Any) -> str:
    """`stringify(value, { lineWidth: 0 })`: block style, insertion order, no folding."""
    return yaml.dump(
        value,
        Dumper=CoreDumper,
        sort_keys=False,
        allow_unicode=True,
        default_flow_style=False,
        width=float("inf"),
    )


def read_yaml_file(path: str) -> Any:
    with open(path, "r", encoding="utf-8") as fh:
        return parse_yaml(fh.read())
