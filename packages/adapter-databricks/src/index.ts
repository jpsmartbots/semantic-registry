import { KG_LAYERS } from "@smartbots/registry-core";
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
    if (o.values && o.values.length) {
      lines.push("");
      lines.push(
        `Allowed values: ${o.values.map((v) => (v.aliases?.length ? `${v.value} (aka ${v.aliases.join(", ")})` : v.value)).join(", ")}`,
      );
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
    lines.push("");
  }

  lines.push(...renderRelationshipSection(objects));
  return lines.join("\n");
}

/** The physical table an entity is backed by (databricks binding.table or source mapping). */
function tableFor(o?: ContextObject): string | undefined {
  if (!o) return undefined;
  const table = (o.binding?.databricks as { table?: unknown } | undefined)?.table;
  if (table) return String(table);
  return o.source_mappings.find((s) => s.platform === "databricks")?.ref;
}

function firstSentence(text: string): string {
  const s = text.replace(/\s+/g, " ").trim();
  const m = /^(.*?[.?!])(\s|$)/.exec(s);
  return (m ? m[1]! : s).slice(0, 160);
}

/** A physical join hint: `t1.from_key = t2.to_key` when keys are bound, else `t1 ↔ t2`. */
function joinHint(rel: ContextObject, byId: Map<string, ContextObject>): string | undefined {
  const r = rel.relation!;
  const st = tableFor(byId.get(r.subject));
  const ot = tableFor(byId.get(r.object));
  const b = rel.binding?.databricks as { from_key?: unknown; to_key?: unknown } | undefined;
  if (st && ot && b?.from_key && b?.to_key) return `join \`${st}\`.${b.from_key} = \`${ot}\`.${b.to_key}`;
  if (st && ot) return `relates \`${st}\` ↔ \`${ot}\``;
  return undefined;
}

/** Relationships grouped by KG layer, with join guidance — how Genie should join tables. */
function renderRelationshipSection(objects: ContextObject[]): string[] {
  const rels = objects.filter((o) => o.type === "relationship" && o.relation);
  if (rels.length === 0) return [];
  const byId = new Map(objects.map((o) => [o.id, o]));
  const order = [...KG_LAYERS, "__other__"];
  const groups = new Map<string, ContextObject[]>();
  for (const r of rels) {
    const key = r.kind && (KG_LAYERS as readonly string[]).includes(r.kind) ? r.kind : r.kind ? r.kind : "__other__";
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }

  const lines: string[] = [
    "## Relationships — how entities relate & join",
    "",
    "Use these governed relationships to join tables correctly. The KG layer names the nature of each edge.",
    "",
  ];
  const keys = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a) === -1 ? order.length : order.indexOf(a);
    const ib = order.indexOf(b) === -1 ? order.length : order.indexOf(b);
    return ia - ib || a.localeCompare(b);
  });
  for (const key of keys) {
    const title = key === "__other__" ? "Unclassified" : key.charAt(0).toUpperCase() + key.slice(1);
    lines.push(`### ${title}`);
    lines.push("");
    for (const rel of groups.get(key)!.sort((a, b) => a.id.localeCompare(b.id))) {
      const r = rel.relation!;
      lines.push(`- **${rel.label}**: \`${r.subject}\` → \`${r.object}\` (${r.cardinality}) — ${firstSentence(rel.definition)}`);
      const hint = joinHint(rel, byId);
      if (hint) lines.push(`  - ${hint}`);
    }
    lines.push("");
  }
  return lines;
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
export { profileScope, classifyRole, statsQuery, parseTopK, isNumericType } from "./profile.js";
export type { ProfileReport, TableProfile, ColumnProfile, ColumnRole, ProfileOptions } from "./profile.js";
