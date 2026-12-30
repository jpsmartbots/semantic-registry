"""Build platform clients from adapters.config.yaml options + environment (databricks.ts / neo4j.ts)."""
from __future__ import annotations

import os

from ..adapters.databricks import DatabricksClient
from ..adapters.neo4j import Neo4jClient
from ..load import LoadedRegistry
from .errors import EXIT, CliError


def databricks_client(loaded: LoadedRegistry) -> DatabricksClient:
    entry = loaded.adapters.adapters.get("databricks")
    opts = entry.options if entry else {}
    host = os.environ.get("DATABRICKS_HOST") or opts.get("host")
    warehouse_id = os.environ.get("DATABRICKS_WAREHOUSE_ID") or opts.get("warehouse_id")
    token = os.environ.get("DATABRICKS_TOKEN")
    if not host or not warehouse_id:
        raise CliError("Databricks host/warehouse not configured. Run `registry connect databricks --host <h> --warehouse <id>`.", EXIT.config)
    if not token:
        raise CliError("DATABRICKS_TOKEN is not set (export it or add it to your env/vault).", EXIT.connectivity)
    return DatabricksClient(host=str(host), warehouse_id=str(warehouse_id), token=token)


def neo4j_client(loaded: LoadedRegistry) -> Neo4jClient:
    entry = loaded.adapters.adapters.get("neo4j")
    opts = entry.options if entry else {}
    host = os.environ.get("NEO4J_HOST") or opts.get("host")
    database = os.environ.get("NEO4J_DATABASE") or opts.get("database") or "neo4j"
    user = os.environ.get("NEO4J_USER")
    password = os.environ.get("NEO4J_PASSWORD")
    if not host:
        raise CliError("Neo4j host not configured. Run `registry connect neo4j --host <h> --database <db>`.", EXIT.config)
    if not user or not password:
        raise CliError("NEO4J_USER / NEO4J_PASSWORD are not set.", EXIT.connectivity)
    return Neo4jClient(host=str(host), user=user, password=password, database=str(database))
