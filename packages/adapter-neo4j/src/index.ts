import type { Adapter, Artifact, ContextObject, GenerateContext } from "@smartbots/registry-core";
import { cypherSchema } from "./cypher.js";

/** Publishes the ontology (entities + relationships) as a Neo4j graph schema. */
export const neo4jAdapter: Adapter = {
  name: "neo4j",
  generate(objects: ContextObject[], _ctx: GenerateContext): Artifact[] {
    const entities = objects.filter((o) => o.type === "entity");
    const relationships = objects.filter((o) => o.type === "relationship");
    if (entities.length === 0) return [];
    const { script } = cypherSchema(entities, relationships);
    return [{ path: "schema.cypher", content: script }];
  },
};

export default neo4jAdapter;

export { cypherSchema, labelFor, relTypeFor, objectsFromNeo4jSchema } from "./cypher.js";
export type { CypherSchema } from "./cypher.js";
export { Neo4jClient } from "./client.js";
export type { Neo4jClientOptions, CypherResult } from "./client.js";
