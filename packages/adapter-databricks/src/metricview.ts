import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { contextObjectSchema } from "@smartbots/registry-core";
import type { ContextObject, DatabricksBinding } from "@smartbots/registry-core";

/** `catalog.schema` (or `catalog.schema.name`) → backtick-quoted parts. */
function quoteFqn(parts: string[]): string {
  return parts.map((p) => `\`${p.replace(/`/g, "")}\``).join(".");
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

function titleCase(slug: string): string {
  return slug
    .split("_")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function bindingToYaml(b: DatabricksBinding): string {
  const doc: Record<string, unknown> = { version: "0.1", source: b.source };
  if (b.filter) doc.filter = b.filter;
  if (b.dimensions.length) doc.dimensions = b.dimensions.map((d) => ({ name: d.name, expr: d.expr }));
  doc.measures = b.measures.map((m) => ({ name: m.name, expr: m.expr }));
  return stringifyYaml(doc);
}

/**
 * Build the DDL to (re)deploy a metric object as a Unity Catalog Metric View in
 * `into` (a `catalog.schema`). ALL workspace-specific DDL lives here so it can be
 * corrected against a real workspace without touching callers.
 */
export function metricViewDDL(obj: ContextObject, into: string): string {
  const b = obj.binding?.databricks;
  if (!b || b.measures.length === 0) {
    throw new Error(`object '${obj.id}' has no deployable Databricks binding (need source + measures).`);
  }
  const name = obj.id.split(".")[1] ?? obj.id;
  const target = quoteFqn([...into.split("."), name]);
  return (
    `CREATE OR REPLACE VIEW ${target}\n` +
    `WITH METRICS\n` +
    `LANGUAGE YAML\n` +
    `AS $$\n${bindingToYaml(b).trimEnd()}\n$$;`
  );
}

/**
 * Extract a Databricks binding from a `SHOW CREATE TABLE` statement for a metric
 * view (the YAML lives between `$$ … $$`). Returns null when the DDL is not a
 * metric view (no YAML block).
 */
export function parseMetricViewDDL(showCreate: string): DatabricksBinding | null {
  const m = /\$\$([\s\S]*?)\$\$/.exec(showCreate);
  if (!m) return null;
  let doc: Record<string, unknown>;
  try {
    doc = (parseYaml(m[1]!) ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!doc.source && !doc.measures) return null;
  const dims = Array.isArray(doc.dimensions) ? doc.dimensions : [];
  const measures = Array.isArray(doc.measures) ? doc.measures : [];
  return {
    source: String(doc.source ?? ""),
    filter: doc.filter ? String(doc.filter) : undefined,
    dimensions: dims.map((d: { name?: unknown; expr?: unknown }) => ({
      name: String(d.name ?? ""),
      expr: String(d.expr ?? ""),
    })),
    measures: measures.map((mm: { name?: unknown; expr?: unknown }) => ({
      name: String(mm.name ?? ""),
      expr: String(mm.expr ?? ""),
    })),
  };
}

/** Build a draft registry metric object from an imported Metric View. */
export function objectFromMetricView(args: {
  viewName: string;
  domain: string;
  binding: DatabricksBinding;
  from: string;
}): ContextObject {
  const slug = slugify(args.viewName);
  const today = new Date().toISOString().slice(0, 10);
  return contextObjectSchema.parse({
    id: `metric.${slug}`,
    type: "metric",
    label: titleCase(slug),
    definition: `Imported from the Databricks Metric View '${args.viewName}'. TODO: confirm the business definition.`,
    domain: args.domain,
    owner: "",
    version: "0.1.0",
    effective_date: today,
    status: "draft",
    binding: { databricks: args.binding },
    provenance: [{ source: `databricks:${args.from}`, ref: args.viewName }],
  });
}
