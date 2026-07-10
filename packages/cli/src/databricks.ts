import { DatabricksClient } from "@smartbots/adapter-databricks";
import type { LoadedRegistry } from "@smartbots/registry-core";
import { CliError, EXIT } from "./errors.js";

/** Build a Databricks client from adapters.config.yaml options + environment. */
export function databricksClient(loaded: LoadedRegistry): DatabricksClient {
  const opts = (loaded.adapters.adapters.databricks?.options ?? {}) as Record<string, unknown>;
  const host = process.env.DATABRICKS_HOST || (opts.host as string | undefined);
  const warehouseId = process.env.DATABRICKS_WAREHOUSE_ID || (opts.warehouse_id as string | undefined);
  const token = process.env.DATABRICKS_TOKEN;
  if (!host || !warehouseId) {
    throw new CliError(
      "Databricks host/warehouse not configured. Run `registry connect databricks --host <h> --warehouse <id>`.",
      EXIT.config,
    );
  }
  if (!token) {
    throw new CliError("DATABRICKS_TOKEN is not set (export it or add it to your env/vault).", EXIT.connectivity);
  }
  return new DatabricksClient({ host, warehouseId, token });
}
