import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { resolveRoot } from "../context.js";
import { databricksClient } from "../databricks.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc } from "../output.js";
import type { GlobalOpts } from "../output.js";

const ADAPTERS_FILE = "adapters.config.yaml";

interface ConnectOpts {
  host?: string;
  warehouse?: string;
  database?: string;
}

type ConfigDoc = { adapters?: Record<string, { enabled?: boolean; options?: Record<string, unknown> }> };

function readConfig(root: string): { path: string; doc: ConfigDoc } {
  const path = join(root, ADAPTERS_FILE);
  const doc = (existsSync(path) ? parseYaml(readFileSync(path, "utf8")) : {}) as ConfigDoc;
  doc.adapters ??= {};
  return { path, doc };
}

/** Persist adapter connection settings (non-secret) to adapters.config.yaml. */
export async function cmdConnect(opts: GlobalOpts & ConnectOpts, platform: string): Promise<void> {
  const root = resolveRoot(opts);

  if (platform === "databricks") {
    if (!opts.host || !opts.warehouse) {
      throw new CliError("connect databricks requires --host <workspace-host> and --warehouse <id>", EXIT.config);
    }
    const { path, doc } = readConfig(root);
    doc.adapters!.databricks = {
      enabled: true,
      options: { ...(doc.adapters!.databricks?.options ?? {}), host: opts.host, warehouse_id: opts.warehouse },
    };
    writeFileSync(path, stringifyYaml(doc));
    line(`${pc.green("saved")} databricks connection to ${ADAPTERS_FILE}`);
    line(pc.dim(`  host: ${opts.host} · warehouse: ${opts.warehouse}`));
    if (process.env.DATABRICKS_TOKEN) {
      try {
        const loaded = { adapters: doc } as unknown as Parameters<typeof databricksClient>[0];
        const ok = await databricksClient(loaded).ping();
        line(ok ? pc.green("✓ connectivity ok") : pc.yellow("connected, but SELECT 1 returned no rows"));
      } catch (err) {
        line(pc.yellow(`connection check failed: ${(err as Error).message}`));
      }
    } else {
      line(pc.dim("  set DATABRICKS_TOKEN to enable import/deploy."));
    }
    return;
  }

  if (platform === "neo4j") {
    if (!opts.host) throw new CliError("connect neo4j requires --host <bolt/https host> [--database <db>]", EXIT.config);
    const { path, doc } = readConfig(root);
    doc.adapters!.neo4j = {
      enabled: true,
      options: { ...(doc.adapters!.neo4j?.options ?? {}), host: opts.host, database: opts.database ?? "neo4j" },
    };
    writeFileSync(path, stringifyYaml(doc));
    line(`${pc.green("saved")} neo4j connection to ${ADAPTERS_FILE}`);
    line(pc.dim(`  host: ${opts.host} · database: ${opts.database ?? "neo4j"}`));
    line(pc.dim("  set NEO4J_USER / NEO4J_PASSWORD to enable import/deploy."));
    return;
  }

  throw new CliError(`Unsupported platform '${platform}'. Supported: databricks, neo4j.`, EXIT.config);
}
