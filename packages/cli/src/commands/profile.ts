import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { profileScope } from "@smartbots/adapter-databricks";
import { loadContext } from "../context.js";
import { databricksClient } from "../databricks.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface ProfileOpts {
  from?: string;
  all?: boolean;
  maxDistinct?: string;
  top?: string;
}

/** Scan Databricks structure + profile column values into a deterministic report. */
export async function cmdProfile(opts: GlobalOpts & ProfileOpts, platform: string): Promise<void> {
  if (platform !== "databricks") {
    throw new CliError(`Unsupported profile source '${platform}'. Supported: databricks.`, EXIT.config);
  }
  if (!opts.from) throw new CliError("profile databricks requires --from <catalog.schema[.table]>", EXIT.config);
  const [catalog, schema, table] = opts.from.split(".");
  if (!catalog || !schema) throw new CliError("--from must be <catalog.schema> (optionally .table)", EXIT.config);

  const ctx = loadContext(opts);
  const client = databricksClient(ctx.loaded);
  const report = await profileScope(
    client,
    { catalog, schema, table },
    {
      all: !!opts.all,
      maxDistinct: opts.maxDistinct ? Number(opts.maxDistinct) : undefined,
      topN: opts.top ? Number(opts.top) : undefined,
    },
  );

  const rel = join("profiles", `${catalog}.${schema}.json`);
  const abs = join(ctx.root, rel);
  mkdirSync(join(ctx.root, "profiles"), { recursive: true });
  writeFileSync(abs, JSON.stringify(report, null, 2) + "\n");

  if (opts.json) return printJson({ wrote: rel, tables: report.tables.length });

  line(`${pc.green("wrote")} ${rel}`);
  for (const t of report.tables) {
    const dims = t.columns.filter((c) => c.role === "dimension").length;
    const withValues = t.columns.filter((c) => c.values?.length).length;
    line(
      `  ${pc.bold(t.name)} — ${t.columns.length} cols · ${dims} dimension(s) · ${withValues} value set(s)`,
    );
  }
  line("");
  line(pc.dim("Now let Claude read profiles/*.json → draft entities, terms (with value sets), relationships."));
}
