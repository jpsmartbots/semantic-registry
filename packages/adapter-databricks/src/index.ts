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

/** Objects that translate to a Metric View artifact. */
function isMetricViewObject(o: ContextObject): boolean {
  return o.type === "metric" || o.type === "business_term" || o.type === "business_rule";
}

function renderMetricView(o: ContextObject): string {
  const doc = {
    name: o.id.split(".")[1] ?? o.id,
    label: o.label,
    version: o.version,
    owner: o.owner,
    definition: o.definition,
    synonyms: o.synonyms,
    filter_rules: o.counter_examples,
    source_mappings: o.source_mappings.map((s) => ({ platform: s.platform, ref: s.ref })),
  };
  return (
    `# Generated from the semantic registry — do not edit by hand.\n` +
    stringifyYaml(doc)
  );
}

function renderGenieInstructions(domain: string, org: string, objects: ContextObject[]): string {
  const sorted = [...objects].sort((a, b) => a.id.localeCompare(b.id));
  const lines: string[] = [
    `# ${org} — ${domain} Genie Space instructions`,
    "",
    "> Generated from the semantic registry. Do not edit in the Genie UI; edit",
    "> the registry and re-publish.",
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
        if (!isMetricViewObject(o)) continue;
        const name = o.id.split(".")[1] ?? o.id;
        artifacts.push({
          path: `${domain}/${name}.metric_view.yaml`,
          content: renderMetricView(o),
        });
      }
    }
    return artifacts.sort((a, b) => a.path.localeCompare(b.path));
  },
};

export default databricksAdapter;
