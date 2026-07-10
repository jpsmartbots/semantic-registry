import { metricViewDDL } from "@smartbots/adapter-databricks";
import { loadContext } from "../context.js";
import { databricksClient } from "../databricks.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface DeployOpts {
  into?: string;
}

/** True when a metric carries enough binding to compile to a deployable Metric View. */
function deployable(obj: { type: string; binding?: { databricks?: { source?: string; measures: unknown[] } } }): boolean {
  const b = obj.binding?.databricks;
  return obj.type === "metric" && !!b?.source && b.measures.length > 0;
}

/** Deploy metric objects as Unity Catalog Metric Views. Live push (or --dry-run). */
export async function cmdDeploy(
  opts: GlobalOpts & DeployOpts,
): Promise<void> {
  if (opts.target && opts.target !== "databricks") {
    throw new CliError(`deploy currently supports --target databricks only.`, EXIT.config);
  }
  if (!opts.into) {
    throw new CliError("deploy requires --into <catalog.schema> (the target for the Metric Views)", EXIT.config);
  }

  const ctx = loadContext(opts);
  const metrics = ctx.loaded.objects.filter(deployable);
  if (metrics.length === 0) {
    throw new CliError("No deployable metrics (need a databricks binding with source + measures).", EXIT.config);
  }

  const plans = metrics.map((o) => ({ id: o.id, ddl: metricViewDDL(o, opts.into!) }));

  if (opts.dryRun) {
    if (opts.json) return printJson({ dryRun: true, into: opts.into, deploys: plans });
    for (const p of plans) {
      line(pc.bold(`-- ${p.id} → ${opts.into}`));
      line(p.ddl);
      line("");
    }
    line(pc.dim(`dry run — ${plans.length} Metric View(s) would be deployed; nothing was applied.`));
    return;
  }

  const client = databricksClient(ctx.loaded);
  const results: { id: string; ok: boolean; error?: string }[] = [];
  for (const p of plans) {
    try {
      await client.execute(p.ddl);
      results.push({ id: p.id, ok: true });
      if (!opts.json) line(`${pc.green("deployed")} ${p.id} → ${opts.into}`);
    } catch (err) {
      results.push({ id: p.id, ok: false, error: (err as Error).message });
      if (!opts.json) line(`${pc.red("failed")} ${p.id}: ${(err as Error).message}`);
    }
  }
  if (opts.json) printJson({ deployed: true, into: opts.into, results });
  const failed = results.filter((r) => !r.ok).length;
  if (failed) process.exitCode = EXIT.connectivity;
}
