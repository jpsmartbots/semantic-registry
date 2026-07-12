import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { objectRelPath, slugFromName, stringifyObject } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";
import { objectsFromMetricView, parseMetricViewYaml } from "@smartbots/adapter-databricks";
import { objectsFromNeo4jSchema } from "@smartbots/adapter-neo4j";
import { loadContext } from "../context.js";
import { databricksClient } from "../databricks.js";
import { neo4jClient } from "../neo4j.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface ImportOpts {
  from?: string;
}

function writeObject(root: string, obj: ContextObject): string {
  const rel = objectRelPath(obj.domain, obj.type, slugFromName(obj.id));
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, stringifyObject(obj));
  return rel;
}

/** Ensure `domain` is declared in registry.config.yaml (fixes unknown-domain). */
function ensureDomainRegistered(root: string, domain: string): void {
  const path = join(root, "registry.config.yaml");
  if (!existsSync(path)) return;
  const doc = (parseYaml(readFileSync(path, "utf8")) ?? {}) as { domains?: string[] };
  const domains = Array.isArray(doc.domains) ? doc.domains : [];
  if (!domains.includes(domain)) {
    doc.domains = [...domains, domain].sort();
    writeFileSync(path, stringifyYaml(doc));
  }
}

export async function cmdImport(opts: GlobalOpts & ImportOpts, platform: string): Promise<void> {
  if (platform === "databricks") return importDatabricks(opts);
  if (platform === "neo4j") return importNeo4j(opts);
  throw new CliError(`Unsupported import source '${platform}'. Supported: databricks, neo4j.`, EXIT.config);
}

/** Import an existing Neo4j graph's schema as draft entity + relationship objects. */
async function importNeo4j(opts: GlobalOpts & ImportOpts): Promise<void> {
  const ctx = loadContext(opts);
  const client = neo4jClient(ctx.loaded);
  const domain = opts.domain || "graph";

  const labelsRes = await client.run("CALL db.labels() YIELD label RETURN label");
  const nodeLabels = (labelsRes[0]?.rows ?? []).map((r) => String(r[0])).filter(Boolean);
  const relsRes = await client.run(
    "MATCH (a)-[r]->(b) RETURN DISTINCT labels(a)[0] AS `from`, type(r) AS type, labels(b)[0] AS `to`",
  );
  const rels = (relsRes[0]?.rows ?? [])
    .map((r) => ({ from: String(r[0]), type: String(r[1]), to: String(r[2]) }))
    .filter((r) => r.from && r.type && r.to);

  const objects = objectsFromNeo4jSchema({ domain, nodeLabels, rels, from: "neo4j" });
  const written = objects.map((o) => writeObject(ctx.root, o));
  if (written.length) ensureDomainRegistered(ctx.root, domain);

  if (opts.json) return printJson({ from: "neo4j", domain, imported: written });
  for (const rel of written) line(`${pc.green("imported")} ${rel}`);
  line("");
  line(`imported ${nodeLabels.length} entit(ies) + ${rels.length} relationship(s) into domain '${domain}'.`);
  if (written.length) line(pc.dim("Review the drafts (definitions + cardinality are TODO), then `registry validate`."));
}

/** Import Databricks Metric Views as a metric_view container + per-measure metrics. */
async function importDatabricks(opts: GlobalOpts & ImportOpts): Promise<void> {
  if (!opts.from) throw new CliError("import databricks requires --from <catalog.schema>", EXIT.config);

  const ctx = loadContext(opts);
  const client = databricksClient(ctx.loaded);

  const [catalog, ...schemaParts] = opts.from.split(".");
  const schema = schemaParts.join(".");
  if (!catalog || !schema) throw new CliError("--from must be <catalog.schema>, e.g. main.hr", EXIT.config);
  const domain = opts.domain || schema;

  // Workspace-specific SQL is isolated here (catalog context avoids cross-catalog SHOW).
  const views = await client.execute(`SHOW VIEWS IN \`${schema}\``, { catalog });
  const nameCol = views.columns.findIndex((c) => /view.?name|table.?name/i.test(c));
  const viewNames = views.rows.map((r) => r[nameCol >= 0 ? nameCol : r.length - 1] ?? "").filter(Boolean);

  const imported: string[] = [];
  const skipped: string[] = [];
  let metricCount = 0;
  for (const name of viewNames) {
    const res = await client.execute(`SHOW CREATE TABLE \`${catalog}\`.\`${schema}\`.\`${name}\``, { catalog });
    const doc = parseMetricViewYaml(res.rows[0]?.[0] ?? "");
    if (!doc) {
      skipped.push(name);
      continue;
    }
    try {
      const { view, metrics } = objectsFromMetricView({ viewName: name, domain, doc, from: opts.from });
      imported.push(writeObject(ctx.root, view));
      for (const m of metrics) {
        imported.push(writeObject(ctx.root, m));
        metricCount++;
      }
    } catch (err) {
      skipped.push(`${name} (${(err as Error).message})`);
    }
  }

  if (imported.length) ensureDomainRegistered(ctx.root, domain);

  if (opts.json) {
    printJson({ from: opts.from, domain, imported, skipped, metrics: metricCount });
    return;
  }
  for (const rel of imported) line(`${pc.green("imported")} ${rel}`);
  line("");
  line(
    `imported ${imported.length - metricCount} metric view(s) + ${metricCount} metric(s) into domain '${domain}', ${skipped.length} skipped.`,
  );
  if (imported.length) line(pc.dim("Review the drafts (owner + definitions are TODO), then `registry validate`."));
}
