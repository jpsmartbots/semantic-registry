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

function bulletList(heading: string, items: string[]): string {
  if (items.length === 0) return "";
  return `\n**${heading}:**\n${items.map((i) => `- ${i}`).join("\n")}\n`;
}

function renderObject(o: ContextObject): string {
  const header = `### ${o.label}  \`${o.id}\`\n\n_v${o.version} · owner: ${o.owner} · status: ${o.status}_\n\n${o.definition}\n`;
  return (
    header +
    bulletList("Included / excluded", o.counter_examples) +
    bulletList("Also known as", o.synonyms) +
    bulletList("Examples", o.examples)
  );
}

function renderContextBlock(domain: string, org: string, objects: ContextObject[]): string {
  const sorted = [...objects].sort((a, b) => a.id.localeCompare(b.id));
  const intro =
    `# ${org} — ${domain} context\n\n` +
    `> Generated from the semantic registry. Do not edit by hand; edit the ` +
    `registry and re-publish.\n\n`;
  return intro + sorted.map(renderObject).join("\n---\n\n") + "\n";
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
  const tool: McpTool = {
    name: `${domain}_context_lookup`,
    description: `Look up governed ${domain} semantic definitions from the registry.`,
    inputSchema: {
      type: "object",
      properties: {
        object_id: {
          type: "string",
          description: "The context object id to resolve.",
          enum: ids,
        },
      },
      required: ["object_id"],
    },
  };
  return JSON.stringify({ tools: [tool] }, null, 2) + "\n";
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
