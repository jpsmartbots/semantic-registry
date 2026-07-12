import { metricViewDDL } from "@smartbots/adapter-databricks";
import { cypherSchema } from "@smartbots/adapter-neo4j";
import type { ContextObject } from "@smartbots/registry-core";
import { loadContext } from "../context.js";
import { databricksClient } from "../databricks.js";
import { neo4jClient } from "../neo4j.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface DeployOpts {
  into?: string;
}

/** Deploy the registry to a live platform. `--target` selects databricks | neo4j. */
export async function cmdDeploy(opts: GlobalOpts & DeployOpts): Promise<void> {
  const target = opts.target ?? "databricks";
  if (target === "databricks") return deployDatabricks(opts);
  if (target === "neo4j") return deployNeo4j(opts);
  throw new CliError(`deploy supports --target databricks | neo4j (got '${target}').`, EXIT.config);
}

async function deployDatabricks(opts: GlobalOpts & DeployOpts): Promise<void> {
  if (!opts.into) {
    throw new CliError("deploy databricks requires --into <catalog.schema> (the target for the Metric Views)", EXIT.config);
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
    if (opts.json) return printJson({ target: "databricks", dryRun: true, into: opts.into, deploys: plans });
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
  if (opts.json) printJson({ target: "databricks", deployed: true, into: opts.into, results });
  if (results.some((r) => !r.ok)) process.exitCode = EXIT.connectivity;
}

async function deployNeo4j(opts: GlobalOpts & DeployOpts): Promise<void> {
  const ctx = loadContext(opts);
  const entities = ctx.loaded.objects.filter((o) => o.type === "entity");
  const relationships = ctx.loaded.objects.filter((o) => o.type === "relationship");
  if (entities.length === 0) throw new CliError("No entities to deploy as a graph schema.", EXIT.config);
  const { statements, script } = cypherSchema(entities, relationships);

  if (opts.dryRun) {
    if (opts.json) return printJson({ target: "neo4j", dryRun: true, statements });
    line(script);
    line(pc.dim(`dry run — ${statements.length} constraint(s) would be applied; nothing was run.`));
    return;
  }

  const client = neo4jClient(ctx.loaded);
  await client.run(statements);
  if (opts.json) return printJson({ target: "neo4j", deployed: true, statements: statements.length });
  line(`${pc.green("deployed")} ${statements.length} constraint(s) to Neo4j`);
}
