"""Context-object schema — a pydantic v2 mirror of packages/core/src/schema.ts
(zod). Models are strict (no type coercion); `.strict()` zod objects forbid
unknown keys, `.passthrough()` ones keep them, plain ones strip them."""
from __future__ import annotations

import re
from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

OBJECT_TYPES = (
    "business_term",
    "metric",
    "metric_view",
    "entity",
    "relationship",
    "business_rule",
    "source_mapping",
    "agent_contract",
    "feedback_signal",
)
ObjectType = Literal[
    "business_term",
    "metric",
    "metric_view",
    "entity",
    "relationship",
    "business_rule",
    "source_mapping",
    "agent_contract",
    "feedback_signal",
]

ID_PREFIX_BY_TYPE: Dict[str, str] = {
    "business_term": "term",
    "metric": "metric",
    "metric_view": "view",
    "entity": "entity",
    "relationship": "rel",
    "business_rule": "rule",
    "source_mapping": "source",
    "agent_contract": "agent",
    "feedback_signal": "feedback",
}

CARDINALITIES = ("one_to_one", "one_to_many", "many_to_one", "many_to_many")
Cardinality = Literal["one_to_one", "one_to_many", "many_to_one", "many_to_many"]

KG_LAYERS = ("temporal", "factual", "process", "authority", "decision", "risk")

OBJECT_STATUSES = ("draft", "approved", "deprecated")
ObjectStatus = Literal["draft", "approved", "deprecated"]

SEMVER_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)$")
OBJECT_ID_RE = re.compile(r"^[a-z_]+\.[a-z0-9_]+$")


class StrictModel(BaseModel):
    """zod `z.object().strict()`"""

    model_config = ConfigDict(strict=True, extra="forbid")


class PassthroughModel(BaseModel):
    """zod `z.object().passthrough()`"""

    model_config = ConfigDict(strict=True, extra="allow")


class StripModel(BaseModel):
    """zod default `z.object()` — unknown keys are dropped."""

    model_config = ConfigDict(strict=True, extra="ignore")


def _check_id(v: str) -> str:
    if not OBJECT_ID_RE.match(v):
        raise ValueError("Invalid")
    return v


class SourceMapping(StripModel):
    platform: str = Field(min_length=1)
    ref: str = Field(min_length=1)


class ValueEntry(PassthroughModel):
    value: str = Field(min_length=1)
    label: Optional[str] = None
    aliases: List[str] = Field(default_factory=list)


class ProvenanceEntry(StrictModel):
    source: str = Field(min_length=1)
    ref: Optional[str] = None
    quote: Optional[str] = None


class DimensionBinding(PassthroughModel):
    name: str = Field(min_length=1)
    expr: str = Field(min_length=1)


class MeasureBinding(PassthroughModel):
    name: str = Field(min_length=1)
    expr: str = Field(min_length=1)


class DatabricksBinding(PassthroughModel):
    version: Optional[Union[str, int, float]] = None
    source: Optional[str] = Field(default=None, min_length=1)
    filter: Optional[str] = None
    comment: Optional[str] = None
    joins: Optional[List[Dict[str, Any]]] = None
    dimensions: List[DimensionBinding] = Field(default_factory=list)
    view: Optional[str] = None
    measure: Optional[MeasureBinding] = None

    @field_validator("view")
    @classmethod
    def _view_id(cls, v: Optional[str]) -> Optional[str]:
        return None if v is None else _check_id(v)


class Binding(StrictModel):
    databricks: Optional[DatabricksBinding] = None


class Relation(StrictModel):
    subject: str
    object: str
    cardinality: Cardinality
    directed: bool = True
    inverse_label: Optional[str] = None

    @field_validator("subject", "object")
    @classmethod
    def _ids(cls, v: str) -> str:
        return _check_id(v)


class ContextObject(StrictModel):
    id: str
    type: ObjectType
    label: str = Field(min_length=1)
    definition: str = Field(min_length=1)
    domain: str = Field(min_length=1)
    owner: Optional[str] = Field(default=None, validate_default=True)
    version: str
    effective_date: str = Field(min_length=1)
    status: ObjectStatus = "draft"
    kind: Optional[str] = None
    entities: List[str] = Field(default_factory=list)
    references: List[str] = Field(default_factory=list)
    synonyms: List[str] = Field(default_factory=list)
    examples: List[str] = Field(default_factory=list)
    counter_examples: List[str] = Field(default_factory=list)
    values: Optional[List[ValueEntry]] = None
    target_platforms: List[str] = Field(default_factory=list)
    source_mappings: List[SourceMapping] = Field(default_factory=list)
    relation: Optional[Relation] = None
    binding: Optional[Binding] = None
    provenance: Optional[List[ProvenanceEntry]] = None
    published: Optional[Dict[str, str]] = None

    @field_validator("id")
    @classmethod
    def _id(cls, v: str) -> str:
        if not OBJECT_ID_RE.match(v):
            raise ValueError("id must be `prefix.snake_case_name`")
        return v

    @field_validator("owner", mode="before")
    @classmethod
    def _owner(cls, v: Any) -> Any:
        return "" if v is None else v

    @field_validator("version")
    @classmethod
    def _version(cls, v: str) -> str:
        if not SEMVER_RE.match(v):
            raise ValueError("version must be semver (major.minor.patch)")
        return v

    @field_validator("references")
    @classmethod
    def _refs(cls, v: List[str]) -> List[str]:
        for r in v:
            _check_id(r)
        return v

    def to_dict(self) -> Dict[str, Any]:
        """The object as zod would output it (defaults applied, absent optionals omitted)."""
        return to_plain(self)

    def with_changes(self, **changes: Any) -> "ContextObject":
        """`{ ...obj, ...changes }` re-validated."""
        d = self.to_dict()
        d.update(changes)
        return parse_context_object(d)


# ---------- zod-like parse / issue reporting ----------


class SchemaIssue(dict):
    """{path: [...], message: str} — the shape of a zod issue we report."""


class SchemaError(ValueError):
    def __init__(self, issues: List[dict]):
        self.issues = issues
        super().__init__("; ".join(f"{'.'.join(map(str, i['path'])) or '(root)'}: {i['message']}" for i in issues))


def _type_name(v: Any) -> str:
    if v is None:
        return "undefined"
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, (int, float)):
        return "number"
    if isinstance(v, str):
        return "string"
    if isinstance(v, list):
        return "array"
    return "object"


def issues_from(err: ValidationError) -> List[dict]:
    """Translate pydantic errors into zod-style `{path, message}` issues."""
    issues: List[dict] = []
    for e in err.errors(include_url=False):
        loc = list(e["loc"])
        t = e["type"]
        inp = e.get("input")
        ctx = e.get("ctx") or {}
        if t == "missing":
            msg = "Required"
        elif t == "extra_forbidden":
            msg = f"Unrecognized key(s) in object: '{loc[-1]}'"
            loc = loc[:-1]
        elif t == "string_too_short":
            msg = f"String must contain at least {ctx.get('min_length', 1)} character(s)"
        elif t in ("literal_error", "enum"):
            exp = ctx.get("expected", "")
            opts = " | ".join(x.strip() for x in exp.replace(" or ", ", ").split(","))
            msg = f"Invalid enum value. Expected {opts}, received '{inp}'"
        elif t == "value_error":
            msg = str(ctx.get("error", e["msg"]))
        elif t.endswith("_type") or t in ("model_type", "dict_type", "list_type", "bool_type", "int_type", "float_type"):
            expected = {
                "string_type": "string",
                "bool_type": "boolean",
                "int_type": "number",
                "float_type": "number",
                "list_type": "array",
                "dict_type": "object",
                "model_type": "object",
            }.get(t, t.replace("_type", ""))
            msg = f"Expected {expected}, received {_type_name(inp)}"
        else:
            msg = e["msg"]
        issues.append({"path": loc, "message": msg})
    return issues


def parse_context_object(raw: Any) -> ContextObject:
    """`contextObjectSchema.parse(raw)` — raises SchemaError with zod-like issues."""
    if not isinstance(raw, dict):
        raise SchemaError([{"path": [], "message": f"Expected object, received {_type_name(raw)}"}])
    try:
        return ContextObject.model_validate(raw)
    except ValidationError as err:
        raise SchemaError(issues_from(err)) from None


def safe_parse_context_object(raw: Any):
    """`contextObjectSchema.safeParse(raw)` → (object | None, issues)."""
    try:
        return parse_context_object(raw), []
    except SchemaError as err:
        return None, err.issues


def _optional_none(field) -> bool:  # noqa: ANN001
    return (not field.is_required()) and field.default is None


def to_plain(value: Any) -> Any:
    """Convert models (recursively) to plain JSON-compatible data, omitting
    optional members that are unset (JSON.stringify drops `undefined`)."""
    if isinstance(value, BaseModel):
        out: Dict[str, Any] = {}
        for name, field in type(value).model_fields.items():
            v = getattr(value, name)
            if v is None and _optional_none(field):
                continue
            out[name] = to_plain(v)
        for k, v in (value.model_extra or {}).items():
            out[k] = to_plain(v)
        return out
    if isinstance(value, dict):
        return {k: to_plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_plain(v) for v in value]
    return value


__all__ = [
    "OBJECT_TYPES",
    "ObjectType",
    "ID_PREFIX_BY_TYPE",
    "CARDINALITIES",
    "Cardinality",
    "KG_LAYERS",
    "OBJECT_STATUSES",
    "ObjectStatus",
    "SEMVER_RE",
    "OBJECT_ID_RE",
    "SourceMapping",
    "ValueEntry",
    "ProvenanceEntry",
    "DimensionBinding",
    "MeasureBinding",
    "DatabricksBinding",
    "Binding",
    "Relation",
    "ContextObject",
    "SchemaError",
    "issues_from",
    "parse_context_object",
    "safe_parse_context_object",
    "to_plain",
    "StrictModel",
    "PassthroughModel",
    "StripModel",
]
