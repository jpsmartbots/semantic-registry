import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { objectRelPath, slugFromName, stringifyObject } from "@smartbots/registry-core";
import { loadContext } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

const DOMAIN_RE = /^[a-z0-9_]+$/;

function updateConfigDomains(root: string, oldDomain: string, newDomain: string): void {
  const path = join(root, "registry.config.yaml");
  if (!existsSync(path)) return;
  const doc = (parseYaml(readFileSync(path, "utf8")) ?? {}) as { domains?: string[] };
  const domains = new Set(Array.isArray(doc.domains) ? doc.domains : []);
  domains.delete(oldDomain);
  domains.add(newDomain);
  doc.domains = [...domains].sort();
  writeFileSync(path, stringifyYaml(doc));
}

/** Rename a domain: move its objects to the new folder and rewrite their `domain`. */
export function cmdRenameDomain(opts: GlobalOpts, oldDomain: string, newDomain: string): number {
  if (oldDomain === newDomain) throw new CliError("old and new domain are the same", EXIT.config);
  if (!DOMAIN_RE.test(newDomain)) {
    throw new CliError(`invalid domain '${newDomain}' (use lowercase letters, digits, underscores)`, EXIT.config);
  }

  const ctx = loadContext(opts);
  const objs = ctx.loaded.objects.filter((o) => o.domain === oldDomain);
  if (objs.length === 0) throw new CliError(`no objects found in domain '${oldDomain}'`, EXIT.config);

  const moved: string[] = [];
  for (const o of objs) {
    const oldRel = ctx.loaded.files.get(o.id);
    const newRel = objectRelPath(newDomain, o.type, slugFromName(o.id));
    const abs = join(ctx.root, newRel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, stringifyObject({ ...o, domain: newDomain }));
    if (oldRel && oldRel !== newRel) rmSync(join(ctx.root, oldRel), { force: true });
    moved.push(`${oldRel} → ${newRel}`);
  }

  // Remove the now-empty old domain tree, then re-point config.
  rmSync(join(ctx.root, "domains", oldDomain), { recursive: true, force: true });
  updateConfigDomains(ctx.root, oldDomain, newDomain);

  if (opts.json) {
    printJson({ from: oldDomain, to: newDomain, count: objs.length, moved });
    return EXIT.ok;
  }
  for (const m of moved) line(`${pc.green("moved")} ${m}`);
  line("");
  line(`renamed domain '${oldDomain}' → '${newDomain}' (${objs.length} object(s)). Run \`registry validate\`.`);
  return EXIT.ok;
}
