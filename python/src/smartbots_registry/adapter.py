"""Adapter protocol: a pure function of (objects, context) -> files. No I/O."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Protocol

from .config import RegistryConfig
from .schema import ContextObject


@dataclass
class Artifact:
    path: str
    content: str


@dataclass
class GenerateContext:
    config: RegistryConfig
    options: Dict[str, Any] = field(default_factory=dict)


class Adapter(Protocol):
    name: str

    def generate(self, objects: List[ContextObject], ctx: GenerateContext) -> List[Artifact]: ...
