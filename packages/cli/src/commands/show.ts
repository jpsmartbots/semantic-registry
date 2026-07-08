import { buildDependencyGraph } from "@smartbots/registry-core";
import { loadContext } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

export function cmdShow(opts: GlobalOpts, id: string): number {
  const { loaded } = loadContext(opts);
  const obj = loaded.index.get(id);
  if (!obj) throw new CliError(`Object '${id}' not found`, EXIT.config);

  const graph = buildDependencyGraph(loaded.objects);
  const references = [...(graph.forward.get(id) ?? [])].sort();
  const referencedBy = [...(graph.reverse.get(id) ?? [])].sort();

  if (opts.json) {
    printJson({ ...obj, _references: references, _referenced_by: referencedBy });
    return EXIT.ok;
  }

  line(`${pc.bold(obj.label)}  ${pc.dim(obj.id)}`);
  line(`${obj.type} · v${obj.version} · ${obj.status} · owner: ${obj.owner} · domain: ${obj.domain}`);
  line("");
  line(obj.definition);
  if (obj.counter_examples.length) {
    line("");
    line(pc.bold("Included / excluded:"));
    for (const c of obj.counter_examples) line(`  - ${c}`);
  }
  if (obj.synonyms.length) line(`\nSynonyms: ${obj.synonyms.join(", ")}`);
  if (obj.target_platforms.length) line(`Targets: ${obj.target_platforms.join(", ")}`);
  line("");
  line(`References: ${references.length ? references.join(", ") : pc.dim("(none)")}`);
  line(`Referenced by: ${referencedBy.length ? referencedBy.join(", ") : pc.dim("(none)")}`);
  return EXIT.ok;
}
