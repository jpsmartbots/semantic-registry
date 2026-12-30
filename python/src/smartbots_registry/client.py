"""Runtime client for a running `registry serve` (REST) — the `redis` to its
`redis-server`. Thin by design: every method is one POST to /api/tools/<name>;
the server does the deterministic resolution. (packages/serve/src/client.ts)"""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

import httpx

DEFAULT_URL = "http://127.0.0.1:7000"
DEFAULT_TIMEOUT = 5.0


class ContextServerError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _headers(token: Optional[str]) -> Dict[str, str]:
    h = {"content-type": "application/json"}
    if token:
        h["authorization"] = f"Bearer {token}"
    return h


def _decode(path: str, res: httpx.Response) -> Any:
    text = res.text
    try:
        data = json.loads(text) if text else None
    except ValueError:
        data = None
    if res.status_code >= 400:
        msg = (data or {}).get("error") if isinstance(data, dict) else None
        if msg is None:
            msg = text or res.reason_phrase
        raise ContextServerError(res.status_code, f"{path} → {res.status_code}: {msg}")
    return data


# ---------- tool schemas (for the Anthropic / OpenAI SDKs) ----------

_SCOPE_PROPS = {
    "agent_id": {"type": "string", "description": "Agent contract id for scoping (e.g. 'agent.finance_genie')"},
    "domains": {"type": "array", "items": {"type": "string"}, "description": "Restrict to these registry domains"},
}

TOOL_SCHEMAS: List[Dict[str, Any]] = [
    {
        "name": "bootstrap",
        "description": "Call once at agent start. Returns the scoped ontology (entities + relationships), the most important governed terms with value sets, and an index of every object you can ask about.",
        "input_schema": {
            "type": "object",
            "properties": {**_SCOPE_PROPS, "hot_terms": {"type": "number", "description": "How many hot terms to include in full (default 12)"}},
            "required": [],
        },
    },
    {
        "name": "define",
        "description": "The governed definition of a term/entity/rule: definition, counter-examples (what is EXCLUDED), synonyms, value set, owner, status, and bindings. Ambiguity returns candidates, never a guess.",
        "input_schema": {
            "type": "object",
            "properties": {**_SCOPE_PROPS, "term": {"type": "string", "description": "Id, label, or synonym (e.g. 'active_employee' or 'active headcount')"}},
            "required": ["term"],
        },
    },
    {
        "name": "resolve_value",
        "description": "Map a raw value to its canonical form via the governed value set (e.g. field 'region', value 'North Virginia' -> 'us-east-1'). Deterministic alias lookup.",
        "input_schema": {
            "type": "object",
            "properties": {
                **_SCOPE_PROPS,
                "field": {"type": "string", "description": "The term/column the value belongs to (e.g. 'employment type')"},
                "value": {"type": "string", "description": "The raw value to canonicalize (e.g. 'FT')"},
            },
            "required": ["field", "value"],
        },
    },
    {
        "name": "neighborhood",
        "description": "The subgraph around an entity: related entities, the relationships between them (with cardinality and KG layer), and the terms/metrics/rules attached to it.",
        "input_schema": {
            "type": "object",
            "properties": {
                **_SCOPE_PROPS,
                "entity": {"type": "string", "description": "Entity id or name (e.g. 'entity.employee' or 'employee')"},
                "depth": {"type": "number", "description": "Hops to expand (default 1, max 4)"},
                "kinds": {"type": "array", "items": {"type": "string"}, "description": "Filter relationship kinds (factual, process, authority, ...)"},
            },
            "required": ["entity"],
        },
    },
    {
        "name": "metric",
        "description": "A metric's governed definition and its physical binding (measure expression, view, dimensions).",
        "input_schema": {
            "type": "object",
            "properties": {**_SCOPE_PROPS, "metric": {"type": "string", "description": "Metric id or name (e.g. 'metric.headcount')"}},
            "required": ["metric"],
        },
    },
    {
        "name": "search",
        "description": "Lexical search over labels, synonyms, ids, and definitions. Returns ranked candidates to feed into define/metric.",
        "input_schema": {
            "type": "object",
            "properties": {
                **_SCOPE_PROPS,
                "query": {"type": "string"},
                "types": {"type": "array", "items": {"type": "string"}, "description": "Filter by object type (business_term, entity, metric, ...)"},
                "limit": {"type": "number"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "manifest",
        "description": "What this registry serves: org, domains, object counts, snapshot version, available tools.",
        "input_schema": {"type": "object", "properties": {**_SCOPE_PROPS}, "required": []},
    },
]

QUERY_TOOL_SCHEMA: Dict[str, Any] = {
    "name": "query",
    "description": "Execute a single read-only SELECT against the connected Databricks warehouse. ALWAYS derive the SQL from a governed binding (metric/define first) — never from memory — and pass the source object ids in derived_from for the audit trail. Row-capped; write/DDL statements are rejected.",
    "input_schema": {
        "type": "object",
        "properties": {
            "sql": {"type": "string", "description": "A single SELECT (or WITH ... SELECT) statement"},
            "derived_from": {"type": "array", "items": {"type": "string"}, "description": "Registry object ids the SQL was derived from (e.g. ['metric.avg_transaction_value'])"},
            "limit": {"type": "number", "description": "Row cap (default 100, max 1000)"},
        },
        "required": ["sql"],
    },
}


def tool_schemas(format: str = "anthropic", query: bool = False) -> List[Dict[str, Any]]:  # noqa: A002
    """The registry's tools as JSON-schema function definitions.

    `format="anthropic"` → `{name, description, input_schema}` (Messages API `tools`).
    `format="openai"`    → `{type: "function", function: {name, description, parameters}}`.
    Pass `query=True` to include the optional SQL tool (server must run with --query).
    """
    tools = [json.loads(json.dumps(t)) for t in TOOL_SCHEMAS]
    if query:
        tools.append(json.loads(json.dumps(QUERY_TOOL_SCHEMA)))
    if format == "anthropic":
        return tools
    if format == "openai":
        return [{"type": "function", "function": {"name": t["name"], "description": t["description"], "parameters": t["input_schema"]}} for t in tools]
    raise ValueError("format must be 'anthropic' or 'openai'")


class _Base:
    def __init__(self, url: Optional[str] = None, token: Optional[str] = None, agent_id: Optional[str] = None,
                 domains: Optional[List[str]] = None, timeout: float = DEFAULT_TIMEOUT):
        self.url = (url or DEFAULT_URL).rstrip("/")
        self._token = token
        self._scope: Dict[str, Any] = {}
        if agent_id is not None:
            self._scope["agent_id"] = agent_id
        if domains is not None:
            self._scope["domains"] = domains
        self.timeout = timeout

    @staticmethod
    def tool_schemas(format: str = "anthropic", query: bool = False) -> List[Dict[str, Any]]:  # noqa: A002
        return tool_schemas(format, query)

    def _params(self, params: Dict[str, Any]) -> Dict[str, Any]:
        merged = {**self._scope, **params}
        return {k: v for k, v in merged.items() if v is not None}


class ContextClient(_Base):
    """Synchronous client (httpx)."""

    def __init__(self, url: Optional[str] = None, token: Optional[str] = None, agent_id: Optional[str] = None,
                 domains: Optional[List[str]] = None, timeout: float = DEFAULT_TIMEOUT, client: Optional[httpx.Client] = None):
        super().__init__(url, token, agent_id, domains, timeout)
        self._http = client or httpx.Client(timeout=timeout)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> "ContextClient":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()

    def _request(self, method: str, path: str, body: Any = None) -> Any:
        res = self._http.request(method, f"{self.url}{path}", headers=_headers(self._token),
                                 content=None if body is None else json.dumps(body), timeout=self.timeout)
        return _decode(path, res)

    def call(self, tool: str, params: Optional[Dict[str, Any]] = None, **kwargs: Any) -> Dict[str, Any]:
        """Call any tool by name; returns the full envelope (with registry_version)."""
        return self._request("POST", f"/api/tools/{tool}", self._params({**(params or {}), **kwargs}))

    def dispatch(self, name: str, arguments: Dict[str, Any]) -> Any:
        """Run a tool call from an LLM (`name` + its JSON arguments) and return the `result`."""
        return self.call(name, arguments)["result"]

    def health(self) -> Dict[str, Any]:
        return self._request("GET", "/healthz")

    def manifest(self) -> Dict[str, Any]:
        return self._request("GET", "/api/manifest")

    def bootstrap(self, hot_terms: Optional[int] = None, **scope: Any) -> Dict[str, Any]:
        return self.call("bootstrap", {**scope, "hot_terms": hot_terms})

    def define(self, term: str, **scope: Any) -> Dict[str, Any]:
        return self.call("define", {**scope, "term": term})

    def resolve_value(self, field: str, value: str, **scope: Any) -> Dict[str, Any]:
        return self.call("resolve_value", {**scope, "field": field, "value": value})

    def neighborhood(self, entity: str, depth: Optional[int] = None, kinds: Optional[List[str]] = None, **scope: Any) -> Dict[str, Any]:
        return self.call("neighborhood", {**scope, "entity": entity, "depth": depth, "kinds": kinds})

    def metric(self, name: str, **scope: Any) -> Dict[str, Any]:
        return self.call("metric", {**scope, "metric": name})

    def search(self, query: str, types: Optional[List[str]] = None, limit: Optional[int] = None, **scope: Any) -> Dict[str, Any]:
        return self.call("search", {**scope, "query": query, "types": types, "limit": limit})

    def query(self, sql: str, derived_from: Optional[List[str]] = None, limit: Optional[int] = None) -> Dict[str, Any]:
        return self.call("query", {"sql": sql, "derived_from": derived_from, "limit": limit})

    def reload(self) -> Dict[str, Any]:
        return self._request("POST", "/api/reload")

    resolveValue = resolve_value


class AsyncContextClient(_Base):
    """asyncio client (httpx.AsyncClient)."""

    def __init__(self, url: Optional[str] = None, token: Optional[str] = None, agent_id: Optional[str] = None,
                 domains: Optional[List[str]] = None, timeout: float = DEFAULT_TIMEOUT, client: Optional[httpx.AsyncClient] = None):
        super().__init__(url, token, agent_id, domains, timeout)
        self._http = client or httpx.AsyncClient(timeout=timeout)

    async def aclose(self) -> None:
        await self._http.aclose()

    async def __aenter__(self) -> "AsyncContextClient":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.aclose()

    async def _request(self, method: str, path: str, body: Any = None) -> Any:
        res = await self._http.request(method, f"{self.url}{path}", headers=_headers(self._token),
                                       content=None if body is None else json.dumps(body), timeout=self.timeout)
        return _decode(path, res)

    async def call(self, tool: str, params: Optional[Dict[str, Any]] = None, **kwargs: Any) -> Dict[str, Any]:
        return await self._request("POST", f"/api/tools/{tool}", self._params({**(params or {}), **kwargs}))

    async def dispatch(self, name: str, arguments: Dict[str, Any]) -> Any:
        return (await self.call(name, arguments))["result"]

    async def health(self) -> Dict[str, Any]:
        return await self._request("GET", "/healthz")

    async def manifest(self) -> Dict[str, Any]:
        return await self._request("GET", "/api/manifest")

    async def bootstrap(self, hot_terms: Optional[int] = None, **scope: Any) -> Dict[str, Any]:
        return await self.call("bootstrap", {**scope, "hot_terms": hot_terms})

    async def define(self, term: str, **scope: Any) -> Dict[str, Any]:
        return await self.call("define", {**scope, "term": term})

    async def resolve_value(self, field: str, value: str, **scope: Any) -> Dict[str, Any]:
        return await self.call("resolve_value", {**scope, "field": field, "value": value})

    async def neighborhood(self, entity: str, depth: Optional[int] = None, kinds: Optional[List[str]] = None, **scope: Any) -> Dict[str, Any]:
        return await self.call("neighborhood", {**scope, "entity": entity, "depth": depth, "kinds": kinds})

    async def metric(self, name: str, **scope: Any) -> Dict[str, Any]:
        return await self.call("metric", {**scope, "metric": name})

    async def search(self, query: str, types: Optional[List[str]] = None, limit: Optional[int] = None, **scope: Any) -> Dict[str, Any]:
        return await self.call("search", {**scope, "query": query, "types": types, "limit": limit})

    async def query(self, sql: str, derived_from: Optional[List[str]] = None, limit: Optional[int] = None) -> Dict[str, Any]:
        return await self.call("query", {"sql": sql, "derived_from": derived_from, "limit": limit})

    async def reload(self) -> Dict[str, Any]:
        return await self._request("POST", "/api/reload")
