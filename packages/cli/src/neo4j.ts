import { Neo4jClient } from "@smartbots/adapter-neo4j";
import type { LoadedRegistry } from "@smartbots/registry-core";
import { CliError, EXIT } from "./errors.js";

/** Build a Neo4j client from adapters.config.yaml options + environment. */
export function neo4jClient(loaded: LoadedRegistry): Neo4jClient {
  const opts = (loaded.adapters.adapters.neo4j?.options ?? {}) as Record<string, unknown>;
  const host = process.env.NEO4J_HOST || (opts.host as string | undefined);
  const database = process.env.NEO4J_DATABASE || (opts.database as string | undefined) || "neo4j";
  const user = process.env.NEO4J_USER;
  const password = process.env.NEO4J_PASSWORD;
  if (!host) {
    throw new CliError("Neo4j host not configured. Run `registry connect neo4j --host <h> --database <db>`.", EXIT.config);
  }
  if (!user || !password) {
    throw new CliError("NEO4J_USER / NEO4J_PASSWORD are not set.", EXIT.connectivity);
  }
  return new Neo4jClient({ host, database, user, password });
}
