import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { contextObjectSchema } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";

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
 * Assemble the full Metric View spec doc from a `metric_view` object and its
 * member `metric` objects — the view supplies source/joins/dimensions, the
 * members supply the measures (sorted by id for determinism). Preserves every
 * pass-through attribute so a re-deploy is lossless.
 */
export function assembleView(view: ContextObject, members: ContextObject[]): Record<string, unknown> {
  const b = (view.binding?.databricks ?? {}) as Record<string, unknown>;
  const doc: Record<string, unknown> = { version: b.version ?? "0.1", source: b.source };
  for (const k of ["filter", "comment", "joins", "dimensions"]) {
    if (b[k] !== undefined) doc[k] = b[k];
  }
  for (const k of Object.keys(b)) {
    if (k === "measure" || k === "view" || k in doc) continue;
    doc[k] = b[k];
  }
  doc.measures = [...members]
    .sort((a, z) => a.id.localeCompare(z.id))
    .map((m) => m.binding?.databricks?.measure)
    .filter(Boolean);
  return doc;
}

export function metricViewBodyYaml(doc: Record<string, unknown>): string {
  // YAML 1.2 (this lib) emits `on:` bare, but Databricks' metric-view parser reads
  // `on`/`off`/`yes`/`no` as booleans (YAML 1.1). Quote those keys so a join's
  // `on:` stays a string key.
  return stringifyYaml(doc, { lineWidth: 0 }).replace(/^(\s*)(on|off|yes|no):(\s)/gim, '$1"$2":$3');
}

/**
 * DDL to (re)deploy a metric_view (+ its member metrics) as a Unity Catalog
 * Metric View in `into` (a `catalog.schema`). All workspace-specific DDL is here.
 */
export function metricViewDDL(view: ContextObject, members: ContextObject[], into: string): string {
  const doc = assembleView(view, members);
  if (!doc.source || (doc.measures as unknown[]).length === 0) {
    throw new Error(`metric_view '${view.id}' is not deployable (need source + at least one member metric).`);
  }
  const name = view.id.split(".")[1] ?? view.id;
  const target = quoteFqn([...into.split("."), name]);
  return (
    `CREATE OR REPLACE VIEW ${target}\n` +
    `WITH METRICS\n` +
    `LANGUAGE YAML\n` +
    `AS $$\n${metricViewBodyYaml(doc).trimEnd()}\n$$;`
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
 * Explode an imported Metric View doc into a `metric_view` container object plus
 * one `metric` object per measure (each referencing the view). Uses the view's
 * `comment` and each measure's `display_name`/`comment`/`synonyms` as governance
 * seed material.
 */
export function objectsFromMetricView(args: {
  viewName: string;
  domain: string;
  doc: Record<string, unknown>;
  from: string;
}): { view: ContextObject; metrics: ContextObject[] } {
  const { doc, domain, viewName, from } = args;
  const slug = slugify(viewName);
  const viewId = `view.${slug}`;
  const today = new Date().toISOString().slice(0, 10);
  const provenance = [{ source: `databricks:${from}`, ref: viewName }];
  const viewComment = typeof doc.comment === "string" ? doc.comment.trim() : "";

  const containerBinding: Record<string, unknown> = { version: doc.version ?? "0.1", source: doc.source };
  for (const k of ["filter", "comment", "joins", "dimensions"]) {
    if (doc[k] !== undefined) containerBinding[k] = doc[k];
  }

  const view = contextObjectSchema.parse({
    id: viewId,
    type: "metric_view",
    label: titleCase(slug),
    definition: viewComment || `Imported Databricks Metric View '${viewName}'. TODO: confirm the business definition.`,
    domain,
    owner: "",
    version: "0.1.0",
    effective_date: today,
    status: "draft",
    binding: { databricks: containerBinding },
    provenance,
  });

  const measures = Array.isArray(doc.measures) ? (doc.measures as Record<string, unknown>[]) : [];
  const metrics = measures.map((m) => {
    const mName = String(m.name ?? "measure");
    const mSlug = slugify(mName);
    const label = typeof m.display_name === "string" && m.display_name ? m.display_name : titleCase(mSlug);
    const comment = typeof m.comment === "string" ? m.comment.trim() : "";
    const synonyms = Array.isArray(m.synonyms) ? m.synonyms.map(String) : [];
    return contextObjectSchema.parse({
      id: `metric.${mSlug}`,
      type: "metric",
      label,
      definition: comment || `${label} — imported measure. TODO: confirm the business definition.`,
      domain,
      owner: "",
      version: "0.1.0",
      effective_date: today,
      status: "draft",
      synonyms,
      binding: { databricks: { view: viewId, measure: m } },
      provenance,
    });
  });

  return { view, metrics };
}
