import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { objectRelPath, slugFromName, stringifyObject } from "@smartbots/registry-core";
import { objectFromMetricView, parseMetricViewYaml } from "@smartbots/adapter-databricks";
import { loadContext } from "../context.js";
import { databricksClient } from "../databricks.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface ImportOpts {
  from?: string;
}

/** Import existing Databricks Metric Views into the registry as draft objects. */
export async function cmdImport(
  opts: GlobalOpts & ImportOpts,
  platform: string,
): Promise<void> {
  if (platform !== "databricks") {
    throw new CliError(`Unsupported import source '${platform}'. Supported: databricks.`, EXIT.config);
  }
  if (!opts.from) throw new CliError("import databricks requires --from <catalog.schema>", EXIT.config);

  const ctx = loadContext(opts);
  const client = databricksClient(ctx.loaded);

  const [catalog, ...schemaParts] = opts.from.split(".");
  const schema = schemaParts.join(".");
  if (!catalog || !schema) {
    throw new CliError("--from must be <catalog.schema>, e.g. main.hr", EXIT.config);
  }
  const domain = opts.domain || schema;

  // Workspace-specific SQL is isolated here so the probe step can adjust it.
  // The catalog/schema context avoids the cross-catalog SHOW restriction.
  const views = await client.execute(`SHOW VIEWS IN \`${schema}\``, { catalog });
  const nameCol = views.columns.findIndex((c) => /view.?name|table.?name/i.test(c));
  const viewNames = views.rows.map((r) => r[nameCol >= 0 ? nameCol : r.length - 1] ?? "").filter(Boolean);

  const imported: string[] = [];
  const skipped: string[] = [];
  for (const name of viewNames) {
    const res = await client.execute(
      `SHOW CREATE TABLE \`${catalog}\`.\`${schema}\`.\`${name}\``,
      { catalog },
    );
    const ddl = res.rows[0]?.[0] ?? "";
    const doc = parseMetricViewYaml(ddl);
    if (!doc) {
      skipped.push(name);
      continue;
    }
    try {
      const obj = objectFromMetricView({ viewName: name, domain, doc, from: opts.from });
      const rel = objectRelPath(obj.domain, obj.type, slugFromName(obj.id));
      const abs = join(ctx.root, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, stringifyObject(obj));
      imported.push(rel);
    } catch (err) {
      skipped.push(`${name} (${(err as Error).message})`);
    }
  }

  if (opts.json) {
    printJson({ from: opts.from, domain, imported, skipped });
    return;
  }
  for (const rel of imported) line(`${pc.green("imported")} ${rel}`);
  line("");
  line(`${imported.length} metric view(s) imported into domain '${domain}', ${skipped.length} non-metric view(s) skipped.`);
  if (imported.length) line(pc.dim("Review the drafts (owner + definition are TODO), then `registry validate`."));
}
