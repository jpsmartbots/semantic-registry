import { stringify as stringifyYaml } from "yaml";
import type { Adapter, Artifact, ContextObject, GenerateContext } from "@smartbots/registry-core";

function groupByDomain(objects: ContextObject[]): Map<string, ContextObject[]> {
  const map = new Map<string, ContextObject[]>();
  for (const o of objects) {
    const list = map.get(o.domain) ?? [];
    list.push(o);
    map.set(o.domain, list);
  }
  return map;
}

function nameOf(o: ContextObject): string {
  return o.id.split(".")[1] ?? o.id;
}

/**
 * Render a deployable Unity Catalog Metric View from a metric object's Databricks
 * binding. Throws if the metric declares a binding but no measure expression —
 * a metric view is not queryable without a measure, and silently dropping it
 * would hide the mistake.
 */
function renderMetricView(o: ContextObject): string {
  const b = o.binding!.databricks!;
  if (b.measures.length === 0) {
    throw new Error(
      `metric '${o.id}' has a databricks binding but no measures — a Metric View requires at least one.`,
    );
  }
  const doc: Record<string, unknown> = {
    version: "0.1",
    source: b.source,
  };
  if (b.filter) doc.filter = b.filter;
  if (b.dimensions.length) {
    doc.dimensions = b.dimensions.map((d) => ({ name: d.name, expr: d.expr }));
  }
  doc.measures = b.measures.map((m) => ({ name: m.name, expr: m.expr }));
  return (
    `# ${o.label} (${o.id}, v${o.version}) — generated from the semantic registry.\n` +
    `# Do not edit here; edit the registry and re-publish.\n` +
    stringifyYaml(doc)
  );
}

/** True when a metric carries enough binding to compile to a deployable Metric View. */
function isDeployableMetric(o: ContextObject): boolean {
  return o.type === "metric" && !!o.binding?.databricks?.source;
}

function renderGenieInstructions(domain: string, org: string, objects: ContextObject[]): string {
  const sorted = [...objects].sort((a, b) => a.id.localeCompare(b.id));
  const lines: string[] = [
    `# ${org} — ${domain} Genie Space instructions`,
    "",
    "> Generated from the semantic registry. Do not edit in the Genie UI; edit",
    "> the registry and re-publish. Paste these into the Genie Space general",
    "> instructions; deploy the metric_view YAML files as Unity Catalog Metric Views.",
    "",
  ];
  for (const o of sorted) {
    lines.push(`## ${o.label} (\`${o.id}\`, v${o.version})`);
    lines.push("");
    lines.push(o.definition);
    if (o.counter_examples.length) {
      lines.push("");
      lines.push("Scope rules:");
      for (const c of o.counter_examples) lines.push(`- ${c}`);
    }
    if (o.synonyms.length) {
      lines.push("");
      lines.push(`Synonyms: ${o.synonyms.join(", ")}`);
    }
    const b = o.binding?.databricks;
    if (b) {
      lines.push("");
      const measures = b.measures.map((m) => `\`${m.name}\``).join(", ");
      lines.push(`Backed by \`${b.source}\`${measures ? ` · measures: ${measures}` : ""}.`);
      if (isDeployableMetric(o)) {
        lines.push(`Query via the \`${nameOf(o)}\` Metric View.`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** Publishes context objects to Databricks Metric Views + Genie instructions. */
export const databricksAdapter: Adapter = {
  name: "databricks",
  generate(objects: ContextObject[], ctx: GenerateContext): Artifact[] {
    const artifacts: Artifact[] = [];
    for (const [domain, domainObjects] of groupByDomain(objects)) {
      artifacts.push({
        path: `${domain}/genie_instructions.md`,
        content: renderGenieInstructions(domain, ctx.config.org, domainObjects),
      });
      for (const o of domainObjects) {
        if (isDeployableMetric(o)) {
          artifacts.push({
            path: `${domain}/metric_views/${nameOf(o)}.yaml`,
            content: renderMetricView(o),
          });
        }
      }
    }
    return artifacts.sort((a, b) => a.path.localeCompare(b.path));
  },
};

export default databricksAdapter;

export { DatabricksClient } from "./client.js";
export type { DatabricksClientOptions, QueryResult } from "./client.js";
export { metricViewDDL, parseMetricViewDDL, objectFromMetricView } from "./metricview.js";
