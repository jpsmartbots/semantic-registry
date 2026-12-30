import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { SnapshotHolder } from "./rest.js";
import * as tools from "./tools.js";
import { runQuery } from "./query.js";

export interface McpOptions {
  /** Mount the optional read-only SQL execution tool (`--query`). */
  query?: boolean;
  /** Local DuckDB file for the query tool (offline engine); default Databricks. */
  db?: string;
}

const scopeShape = {
  agent_id: z.string().optional().describe("Agent contract id for scoping (e.g. 'agent.finance_genie')"),
  domains: z.array(z.string()).optional().describe("Restrict to these registry domains"),
};

function text(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

/**
 * MCP transport: the universal way for agents to consume the registry. Same
 * deterministic tools as REST, exposed as MCP tools over stdio.
 */
export function buildMcpServer(holder: SnapshotHolder, opts: McpOptions = {}): McpServer {
  const server = new McpServer({ name: "semantic-registry", version: "0.1.0" });
  const snap = () => holder.current;
  const wrap = (scope: tools.ScopeOpts, result: unknown) =>
    text(tools.envelope(snap(), tools.resolveScope(snap(), scope), result));

  server.registerTool(
    "bootstrap",
    {
      title: "Bootstrap context pack",
      description:
        "Call once at agent start. Returns the scoped ontology (entities + relationships), the most important governed terms with value sets, and an index of every object you can ask about.",
      inputSchema: { ...scopeShape, hot_terms: z.number().optional().describe("How many hot terms to include in full (default 12)") },
    },
    async (args) => wrap(args, tools.bootstrap(snap(), args)),
  );

  server.registerTool(
    "define",
    {
      title: "Define a business term",
      description:
        "The governed definition of a term/entity/rule: definition, counter-examples (what is EXCLUDED), synonyms, value set, owner, status, and bindings. Ambiguity returns candidates, never a guess.",
      inputSchema: { ...scopeShape, term: z.string().describe("Id, label, or synonym (e.g. 'active_employee' or 'active headcount')") },
    },
    async (args) => wrap(args, tools.define(snap(), args)),
  );

  server.registerTool(
    "resolve_value",
    {
      title: "Canonicalize a field value",
      description:
        "Map a raw value to its canonical form via the governed value set (e.g. field 'region', value 'North Virginia' -> 'us-east-1'). Deterministic alias lookup.",
      inputSchema: {
        ...scopeShape,
        field: z.string().describe("The term/column the value belongs to (e.g. 'employment type')"),
        value: z.string().describe("The raw value to canonicalize (e.g. 'FT')"),
      },
    },
    async (args) => wrap(args, tools.resolveValue(snap(), args)),
  );

  server.registerTool(
    "neighborhood",
    {
      title: "Explore the knowledge graph",
      description:
        "The subgraph around an entity: related entities, the relationships between them (with cardinality and KG layer), and the terms/metrics/rules attached to it.",
      inputSchema: {
        ...scopeShape,
        entity: z.string().describe("Entity id or name (e.g. 'entity.employee' or 'employee')"),
        depth: z.number().optional().describe("Hops to expand (default 1, max 4)"),
        kinds: z.array(z.string()).optional().describe("Filter relationship kinds (factual, process, authority, ...)"),
      },
    },
    async (args) => wrap(args, tools.neighborhood(snap(), args)),
  );

  server.registerTool(
    "metric",
    {
      title: "Get a governed metric",
      description: "A metric's governed definition and its physical binding (measure expression, view, dimensions).",
      inputSchema: { ...scopeShape, metric: z.string().describe("Metric id or name (e.g. 'metric.headcount')") },
    },
    async (args) => wrap(args, tools.metric(snap(), args)),
  );

  server.registerTool(
    "search",
    {
      title: "Search the registry",
      description: "Lexical search over labels, synonyms, ids, and definitions. Returns ranked candidates to feed into define/metric.",
      inputSchema: {
        ...scopeShape,
        query: z.string(),
        types: z.array(z.string()).optional().describe("Filter by object type (business_term, entity, metric, ...)"),
        limit: z.number().optional(),
      },
    },
    async (args) => wrap(args, tools.search(snap(), args)),
  );

  if (opts.query) {
    server.registerTool(
      "query",
      {
        title: "Execute a read-only SQL query",
        description:
          "Execute a single read-only SELECT against the connected Databricks warehouse. ALWAYS derive the SQL from a governed binding (metric/define first) — never from memory — and pass the source object ids in derived_from for the audit trail. Row-capped; write/DDL statements are rejected.",
        inputSchema: {
          sql: z.string().describe("A single SELECT (or WITH ... SELECT) statement"),
          derived_from: z.array(z.string()).optional().describe("Registry object ids the SQL was derived from (e.g. ['metric.avg_transaction_value'])"),
          limit: z.number().optional().describe("Row cap (default 100, max 1000)"),
        },
      },
      async (args) => {
        const r = await runQuery({ root: holder.current.root, db: opts.db, registryVersion: holder.current.fingerprint }, args);
        return wrap({}, r);
      },
    );
  }

  server.registerTool(
    "manifest",
    {
      title: "Registry manifest",
      description: "What this registry serves: org, domains, object counts, snapshot version, available tools.",
      inputSchema: { ...scopeShape },
    },
    async (args) => wrap(args, tools.manifest(snap())),
  );

  return server;
}

/** Run the MCP server on stdio. IMPORTANT: stdout is protocol — log to stderr only. */
export async function startMcpStdio(holder: SnapshotHolder, opts: McpOptions = {}): Promise<void> {
  const server = buildMcpServer(holder, opts);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `semantic-registry MCP server on stdio · ${holder.current.org} · ${holder.current.objects.length} objects · ${holder.current.fingerprint}${opts.query ? " · query enabled" : ""}\n`,
  );
}
