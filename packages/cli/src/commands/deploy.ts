import { metricViewDDL } from "@smartbots/adapter-databricks";
import type { ContextObject } from "@smartbots/registry-core";
import { loadContext } from "../context.js";
import { databricksClient } from "../databricks.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface DeployOpts {
  into?: string;
}

/** Deploy metric_view objects (with their member metrics) as Unity Catalog Metric Views. */
export async function cmdDeploy(opts: GlobalOpts & DeployOpts): Promise<void> {
  if (opts.target && opts.target !== "databricks") {
    throw new CliError(`deploy currently supports --target databricks only.`, EXIT.config);
  }
  if (!opts.into) {
    throw new CliError("deploy requires --into <catalog.schema> (the target for the Metric Views)", EXIT.config);
  }

  const ctx = loadContext(opts);
  const membersOf = (view: ContextObject) =>
    ctx.loaded.objects.filter((o) => o.type === "metric" && o.binding?.databricks?.view === view.id);
  const views = ctx.loaded.objects.filter(
    (o) => o.type === "metric_view" && !!o.binding?.databricks?.source && membersOf(o).length > 0,
  );
  if (views.length === 0) {
    throw new CliError("No deployable metric_views (need source + at least one member metric).", EXIT.config);
  }

  const plans = views.map((v) => ({ id: v.id, ddl: metricViewDDL(v, membersOf(v), opts.into!) }));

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
  if (results.some((r) => !r.ok)) process.exitCode = EXIT.connectivity;
}
