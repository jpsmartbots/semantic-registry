import type { Adapter, Artifact, ContextObject, GenerateContext } from "@smartbots/registry-core";
import { assembleView, metricViewBodyYaml } from "./metricview.js";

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

/** Member metrics of a metric_view: metrics whose binding.view points at it. */
function membersOf(view: ContextObject, objects: ContextObject[]): ContextObject[] {
  return objects.filter((o) => o.type === "metric" && o.binding?.databricks?.view === view.id);
}

function renderMetricView(view: ContextObject, members: ContextObject[]): string {
  const doc = assembleView(view, members);
  return (
    `# ${view.label} (${view.id}, v${view.version}) — generated from the semantic registry.\n` +
    `# Do not edit here; edit the registry and re-publish.\n` +
    metricViewBodyYaml(doc)
  );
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
    if (o.type === "metric_view" && o.binding?.databricks?.source) {
      const members = membersOf(o, objects).map((m) => m.label);
      lines.push("");
      lines.push(`Backed by \`${o.binding.databricks.source}\`. Metrics: ${members.join(", ") || "(none yet)"}.`);
    }
    if (o.type === "metric" && o.binding?.databricks?.measure) {
      lines.push("");
      const measure = o.binding.databricks.measure;
      lines.push(`Measure: \`${measure.expr}\`${o.binding.databricks.view ? ` (in ${o.binding.databricks.view})` : ""}.`);
    }
    if (o.type === "relationship" && o.relation) {
      lines.push("");
      const r = o.relation;
      lines.push(`Relates \`${r.subject}\` → \`${r.object}\` (${r.cardinality}${r.inverse_label ? `, inverse: ${r.inverse_label}` : ""}).`);
    }
    lines.push("");
  }

  // Compact join map so Genie knows how the entities relate.
  const rels = sorted.filter((o) => o.type === "relationship" && o.relation);
  if (rels.length) {
    lines.push("## Relationships (how entities relate / join)");
    lines.push("");
    for (const o of rels) {
      const r = o.relation!;
      lines.push(`- **${o.label}**: \`${r.subject}\` → \`${r.object}\` (${r.cardinality})`);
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
        if (o.type !== "metric_view" || !o.binding?.databricks?.source) continue;
        const members = membersOf(o, objects);
        if (members.length === 0) continue;
        artifacts.push({
          path: `${domain}/metric_views/${nameOf(o)}.yaml`,
          content: renderMetricView(o, members),
        });
      }
    }
    return artifacts.sort((a, b) => a.path.localeCompare(b.path));
  },
};

export default databricksAdapter;

export { DatabricksClient } from "./client.js";
export type { DatabricksClientOptions, QueryResult } from "./client.js";
export { metricViewDDL, metricViewBodyYaml, assembleView, parseMetricViewYaml, objectsFromMetricView } from "./metricview.js";
