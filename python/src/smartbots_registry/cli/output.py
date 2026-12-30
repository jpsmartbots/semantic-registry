from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from typing import Any, List, Optional

import click


@dataclass
class GlobalOpts:
    json: bool = False
    domain: Optional[str] = None
    target: Optional[str] = None
    dry_run: bool = False
    verbose: bool = False
    config: Optional[str] = None


def print_json(value: Any) -> None:
    sys.stdout.write(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def line(text: str = "") -> None:
    click.echo(text)


class _PC:
    """picocolors-like helpers; click strips ANSI codes when stdout is not a TTY."""

    @staticmethod
    def red(s: str) -> str:
        return click.style(s, fg="red")

    @staticmethod
    def green(s: str) -> str:
        return click.style(s, fg="green")

    @staticmethod
    def yellow(s: str) -> str:
        return click.style(s, fg="yellow")

    @staticmethod
    def bold(s: str) -> str:
        return click.style(s, bold=True)

    @staticmethod
    def dim(s: str) -> str:
        return click.style(s, dim=True)


pc = _PC()


def severity_color(severity: str):  # noqa: ANN201
    return pc.red if severity == "error" else pc.yellow


def table(headers: List[str], rows: List[List[str]]) -> str:
    widths = [max(len(h), *(len(r[i] if i < len(r) else "") for r in rows)) if rows else len(h) for i, h in enumerate(headers)]

    def fmt(cells: List[str]) -> str:
        return "  ".join((cells[i] if i < len(cells) else "").ljust(widths[i]) for i in range(len(headers))).rstrip()

    out = [pc.bold(fmt(headers)), fmt(["-" * w for w in widths])]
    out += [fmt(r) for r in rows]
    return "\n".join(out)
