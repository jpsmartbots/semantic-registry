import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  idFor,
  objectRelPath,
  OBJECT_TYPES,
  resolveType as resolveTypeCore,
  slugFromName,
} from "@smartbots/registry-core";
import type { ObjectType } from "@smartbots/registry-core";
import { resolveRoot } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

function resolveType(input: string): ObjectType {
  const t = resolveTypeCore(input);
  if (!t) {
    throw new CliError(
      `Unknown type '${input}'. Use one of: ${OBJECT_TYPES.join(", ")} (or their id prefixes).`,
      EXIT.config,
    );
  }
  return t;
}

function template(id: string, type: ObjectType, label: string, domain: string): string {
  const today = new Date().toISOString().slice(0, 10);
  return [
    `id: ${id}`,
    `type: ${type}`,
    `label: ${label}`,
    `definition: TODO — the authoritative definition, in business language.`,
    `domain: ${domain}`,
    `owner: TODO — the accountable steward (team or person).`,
    `version: 0.1.0`,
    `effective_date: "${today}"`,
    `status: draft`,
    ...(type === "entity" || type === "relationship"
      ? [`kind: factual   # KG layer: temporal | factual | process | authority | decision | risk`]
      : []),
    `synonyms: []`,
    `counter_examples:`,
    `  - TODO — what is explicitly EXCLUDED (the load-bearing distinction).`,
    `entities: []`,
    `references: []`,
    `target_platforms: []`,
    `source_mappings: []`,
    ...(type === "relationship"
      ? [
          `relation:`,
          `  subject: entity.TODO   # the source entity id`,
          `  object: entity.TODO    # the target entity id`,
          `  cardinality: many_to_one   # one_to_one | one_to_many | many_to_one | many_to_many`,
        ]
      : []),
    ``,
  ].join("\n");
}

export function cmdNew(
  opts: GlobalOpts,
  typeInput: string,
  name: string,
): number {
  if (!opts.domain) throw new CliError("--domain is required for `new`", EXIT.config);
  const type = resolveType(typeInput);
  const slug = slugFromName(name);
  const id = idFor(type, slug);
  const root = resolveRoot(opts);
  const relPath = objectRelPath(opts.domain, type, slug);
  const abs = join(root, relPath);
  if (existsSync(abs)) {
    throw new CliError(`File already exists: ${relPath}`, EXIT.config);
  }
  const label = slug
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, template(id, type, label, opts.domain));

  if (opts.json) {
    printJson({ created: relPath, id, type });
  } else {
    line(`${pc.green("created")} ${relPath}`);
    line(`  id: ${pc.bold(id)}  ·  fill in the TODOs, then \`registry validate\`.`);
  }
  return EXIT.ok;
}
