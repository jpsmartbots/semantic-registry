import { relative } from "node:path";
import { scaffoldRegistry } from "../scaffold.js";
import type { ScaffoldResult } from "../scaffold.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

/** Scaffold a new registry (the org's private meaning-layer repo) into `dir`. */
export function cmdInit(opts: GlobalOpts & { org?: string; force?: boolean }, dir: string): number {
  let r: ScaffoldResult;
  try {
    r = scaffoldRegistry(dir, { org: opts.org, domain: opts.domain, force: opts.force });
  } catch (e) {
    throw new CliError((e as Error).message.replace("use force", "re-run with --force"), EXIT.config);
  }

  if (opts.json) {
    printJson({ created: r.root, org: r.org, package: r.package, domains: r.domains, files: r.files });
    return EXIT.ok;
  }
  const shown = relative(process.cwd(), r.root) || ".";
  const domain = opts.domain ?? "hr";
  line(pc.green(`\n✓ Created registry "${r.org}" in ${r.root}`) + pc.dim(`  (${r.files} files)`));
  line("");
  line("Next steps:");
  line(pc.bold(`  cd ${shown}`));
  line("  registry doctor                                check config + adapters");
  if (!opts.domain) line(`  edit registry.config.yaml → domains: [${domain}]   declare a domain first`);
  line(`  registry new term active_employee --domain ${domain}  author your first definition`);
  line("  registry serve                                 start the context engine on http://127.0.0.1:7000");
  line("");
  return EXIT.ok;
}
