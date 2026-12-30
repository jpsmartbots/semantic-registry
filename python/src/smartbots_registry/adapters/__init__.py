"""Built-in adapters: pure (objects, context) -> artifacts, plus platform clients."""
from .claude import claude_adapter
from .databricks import DatabricksClient, databricks_adapter
from .glean import glean_adapter
from .neo4j import Neo4jClient, neo4j_adapter

ADAPTERS = {
    "claude": claude_adapter,
    "databricks": databricks_adapter,
    "neo4j": neo4j_adapter,
    "glean": glean_adapter,
}

__all__ = ["ADAPTERS", "claude_adapter", "databricks_adapter", "glean_adapter", "neo4j_adapter", "DatabricksClient", "Neo4jClient"]
