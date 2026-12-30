from __future__ import annotations

from typing import Any, Dict, List, Literal

from pydantic import Field, ValidationError

from .schema import SchemaError, StrictModel, StripModel, issues_from

SCHEMA_VERSION = 1


class Governance(StripModel):
    model: Literal["pr-review", "open-audit"] = "pr-review"
    breaking_change: Literal["gate", "warn"] = "gate"


class RegistryConfig(StrictModel):
    org: str = Field(min_length=1)
    schema_version: int = Field(default=SCHEMA_VERSION, gt=0)
    domains: List[str] = Field(default_factory=list)
    governance: Governance = Field(default_factory=Governance)


class AdapterEntry(StrictModel):
    enabled: bool = True
    options: Dict[str, Any] = Field(default_factory=dict)


class AdaptersConfig(StrictModel):
    adapters: Dict[str, AdapterEntry] = Field(default_factory=dict)


def _parse(model, raw: Any):  # noqa: ANN001
    if raw is None:
        raw = {}
    if not isinstance(raw, dict):
        raise SchemaError([{"path": [], "message": "Expected object, received " + type(raw).__name__}])
    try:
        return model.model_validate(raw)
    except ValidationError as err:
        raise SchemaError(issues_from(err)) from None


def parse_registry_config(raw: Any) -> RegistryConfig:
    return _parse(RegistryConfig, raw)


def parse_adapters_config(raw: Any) -> AdaptersConfig:
    return _parse(AdaptersConfig, raw)
