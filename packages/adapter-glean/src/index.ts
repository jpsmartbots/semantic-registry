import type { Adapter, Artifact, ContextObject, GenerateContext } from "@smartbots/registry-core";
import { gleanDocuments, renderGlossary } from "./glean.js";

function groupByDomain(objects: ContextObject[]): Map<string, ContextObject[]> {
  const map = new Map<string, ContextObject[]>();
  for (const o of objects) {
    const list = map.get(o.domain) ?? [];
    list.push(o);
    map.set(o.domain, list);
  }
  return map;
}

/** Publishes the registry as a governed glossary + Glean indexing documents. */
export const gleanAdapter: Adapter = {
  name: "glean",
  generate(objects: ContextObject[], ctx: GenerateContext): Artifact[] {
    const artifacts: Artifact[] = [];
    for (const [domain, domainObjects] of groupByDomain(objects)) {
      artifacts.push({
        path: `${domain}.glossary.md`,
        content: renderGlossary(domain, ctx.config.org, domainObjects),
      });
      artifacts.push({
        path: `${domain}.glean.json`,
        content: JSON.stringify(gleanDocuments(domain, domainObjects), null, 2) + "\n",
      });
    }
    return artifacts.sort((a, b) => a.path.localeCompare(b.path));
  },
};

export default gleanAdapter;

export { renderGlossary, gleanDocuments } from "./glean.js";
export type { GleanPayload } from "./glean.js";
