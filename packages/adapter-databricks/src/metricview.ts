import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { contextObjectSchema } from "@smartbots/registry-core";
import type { ContextObject, DatabricksBinding } from "@smartbots/registry-core";

/** `catalog.schema` (+ name) → backtick-quoted parts. */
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

/**
 * Serialize a binding to the Metric View YAML body, preserving the full spec
 * (version, source, filter, comment, joins, and all dimension/measure attributes
 * such as display_name, synonyms, and format) so a re-deploy is lossless.
 */
export function metricViewBodyYaml(b: DatabricksBinding): string {
  const bb = b as Record<string, unknown>;
  const doc: Record<string, unknown> = { version: bb.version ?? "0.1", source: bb.source };
  for (const k of ["filter", "comment", "joins", "dimensions", "measures"]) {
    if (bb[k] !== undefined) doc[k] = bb[k];
  }
  for (const k of Object.keys(bb)) if (!(k in doc)) doc[k] = bb[k];
  return stringifyYaml(doc, { lineWidth: 0 });
}

/**
 * DDL to (re)deploy a metric object as a Unity Catalog Metric View in `into`
 * (a `catalog.schema`). All workspace-specific DDL lives here.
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
    `AS $$\n${metricViewBodyYaml(b).trimEnd()}\n$$;`
  );
}

/**
 * Extract the Metric View YAML doc from a `SHOW CREATE TABLE` statement (the YAML
 * lives between `$$ … $$`). Returns the parsed doc, or null when not a metric view.
 */
export function parseMetricViewYaml(showCreate: string): Record<string, unknown> | null {
  const m = /\$\$([\s\S]*?)\$\$/.exec(showCreate);
  if (!m) return null;
  try {
    const doc = parseYaml(m[1]!);
    return doc && typeof doc === "object" && !Array.isArray(doc) ? (doc as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Build a draft registry metric object from an imported Metric View doc. Uses the
 * view's own `comment` as the definition when present; otherwise a TODO stub.
 */
export function objectFromMetricView(args: {
  viewName: string;
  domain: string;
  doc: Record<string, unknown>;
  from: string;
}): ContextObject {
  const slug = slugify(args.viewName);
  const today = new Date().toISOString().slice(0, 10);
  const comment = typeof args.doc.comment === "string" ? args.doc.comment.trim() : "";
  return contextObjectSchema.parse({
    id: `metric.${slug}`,
    type: "metric",
    label: titleCase(slug),
    definition:
      comment || `Imported from the Databricks Metric View '${args.viewName}'. TODO: confirm the business definition.`,
    domain: args.domain,
    owner: "",
    version: "0.1.0",
    effective_date: today,
    status: "draft",
    binding: { databricks: args.doc as DatabricksBinding },
    provenance: [{ source: `databricks:${args.from}`, ref: args.viewName }],
  });
}
