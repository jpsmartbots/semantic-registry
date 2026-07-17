import { KG_LAYERS } from "@smartbots/registry-core";
import type { Adapter, Artifact, ContextObject, GenerateContext } from "@smartbots/registry-core";

function firstSentence(text: string): string {
  const s = text.replace(/\s+/g, " ").trim();
  const m = /^(.*?[.?!])(\s|$)/.exec(s);
  return (m ? m[1]! : s).slice(0, 160);
}

function groupByDomain(objects: ContextObject[]): Map<string, ContextObject[]> {
  const map = new Map<string, ContextObject[]>();
  for (const o of objects) {
    const list = map.get(o.domain) ?? [];
    list.push(o);
    map.set(o.domain, list);
  }
  return map;
}

function bulletList(heading: string, items: string[]): string {
  if (items.length === 0) return "";
  return `\n**${heading}:**\n${items.map((i) => `- ${i}`).join("\n")}\n`;
}

function renderObject(o: ContextObject): string {
  const header = `### ${o.label}  \`${o.id}\`\n\n_v${o.version} · owner: ${o.owner} · status: ${o.status}_\n\n${o.definition}\n`;
  const values = (o.values ?? []).map((v) => (v.aliases?.length ? `${v.value} (aka ${v.aliases.join(", ")})` : v.value));
  return (
    header +
    bulletList("Included / excluded", o.counter_examples) +
    bulletList("Allowed values", values) +
    bulletList("Also known as", o.synonyms) +
    bulletList("Examples", o.examples)
  );
}

function renderOntology(objects: ContextObject[]): string {
  const entities = objects.filter((o) => o.type === "entity").sort((a, b) => a.id.localeCompare(b.id));
  const rels = objects.filter((o) => o.type === "relationship" && o.relation);
  if (entities.length === 0 && rels.length === 0) return "";
  const lines = ["## Ontology (entities & relationships)", ""];

  lines.push("### Entities");
  for (const e of entities) {
    const out = rels
      .filter((r) => r.relation!.subject === e.id)
      .map((r) => `${r.label} → \`${r.relation!.object}\` (${r.relation!.cardinality})`);
    lines.push(`- \`${e.id}\` — ${e.label}${out.length ? `; relationships: ${out.join(", ")}` : ""}`);
  }

  if (rels.length) {
    lines.push("", "### Relationships (by KG layer)");
    const order = [...KG_LAYERS, "__other__"];
    const groups = new Map<string, ContextObject[]>();
    for (const r of rels) {
      const key = r.kind || "__other__";
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
    }
    const keys = [...groups.keys()].sort((a, b) => {
      const ia = order.indexOf(a) === -1 ? order.length : order.indexOf(a);
      const ib = order.indexOf(b) === -1 ? order.length : order.indexOf(b);
      return ia - ib || a.localeCompare(b);
    });
    for (const key of keys) {
      const title = key === "__other__" ? "unclassified" : key;
      lines.push("", `**${title}**`);
      for (const r of groups.get(key)!.sort((a, b) => a.id.localeCompare(b.id))) {
        const rel = r.relation!;
        lines.push(`- ${r.label}: \`${rel.subject}\` → \`${rel.object}\` (${rel.cardinality}) — ${firstSentence(r.definition)}`);
      }
    }
  }
  return lines.join("\n") + "\n";
}

function renderContextBlock(domain: string, org: string, objects: ContextObject[]): string {
  const sorted = [...objects].sort((a, b) => a.id.localeCompare(b.id));
  const intro =
    `# ${org} — ${domain} context\n\n` +
    `> Generated from the semantic registry. Do not edit by hand; edit the ` +
    `registry and re-publish.\n\n`;
  const ontology = renderOntology(objects);
  return intro + (ontology ? ontology + "\n---\n\n" : "") + sorted.map(renderObject).join("\n---\n\n") + "\n";
}

interface McpTool {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required: string[];
  };
}

function renderMcpSpec(domain: string, objects: ContextObject[]): string {
  const ids = objects.map((o) => o.id).sort();
  const tools: McpTool[] = [
    {
      name: `${domain}_context_lookup`,
      description: `Look up governed ${domain} semantic definitions from the registry.`,
      inputSchema: {
        type: "object",
        properties: {
          object_id: { type: "string", description: "The context object id to resolve.", enum: ids },
        },
        required: ["object_id"],
      },
    },
  ];

  const entityIds = objects.filter((o) => o.type === "entity").map((o) => o.id).sort();
  if (entityIds.length > 0) {
    tools.push({
      name: `${domain}_ontology_query`,
      description:
        `Return a ${domain} entity's governed definition plus its relationships ` +
        `(subject/object/cardinality) from the ontology — for graph reasoning over how entities connect.`,
      inputSchema: {
        type: "object",
        properties: {
          entity_id: { type: "string", description: "The entity id to describe.", enum: entityIds },
        },
        required: ["entity_id"],
      },
    });
  }
  return JSON.stringify({ tools }, null, 2) + "\n";
}

/** Publishes context objects to Claude skill context blocks + MCP tool specs. */
export const claudeAdapter: Adapter = {
  name: "claude",
  generate(objects: ContextObject[], ctx: GenerateContext): Artifact[] {
    const artifacts: Artifact[] = [];
    for (const [domain, domainObjects] of groupByDomain(objects)) {
      artifacts.push({
        path: `${domain}.context.md`,
        content: renderContextBlock(domain, ctx.config.org, domainObjects),
      });
      artifacts.push({
        path: `${domain}.mcp.json`,
        content: renderMcpSpec(domain, domainObjects),
      });
    }
    return artifacts.sort((a, b) => a.path.localeCompare(b.path));
  },
};

export default claudeAdapter;
