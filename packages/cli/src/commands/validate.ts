import { countBySeverity, hasErrors, validateRegistry } from "@smartbots/registry-core";
import { loadContext } from "../context.js";
import { EXIT } from "../errors.js";
import { line, pc, printJson, severityColor } from "../output.js";
import type { GlobalOpts } from "../output.js";

export function cmdValidate(opts: GlobalOpts): number {
  const { loaded, manifest } = loadContext(opts);
  let problems = validateRegistry(loaded, manifest);
  if (opts.domain) {
    problems = problems.filter((p) => !p.objectId || loaded.index.get(p.objectId)?.domain === opts.domain);
  }
  const counts = countBySeverity(problems);

  if (opts.json) {
    printJson({ ok: counts.errors === 0, ...counts, problems });
    return hasErrors(problems) ? EXIT.content : EXIT.ok;
  }

  for (const p of problems) {
    const tag = severityColor(p.severity)(p.severity.toUpperCase());
    const where = p.file ? pc.dim(` (${p.file})`) : "";
    line(`${tag} ${p.code}: ${p.message}${where}`);
  }
  if (problems.length === 0) {
    line(pc.green(`✓ ${loaded.objects.length} objects valid`));
  } else {
    line("");
    line(`${counts.errors} error(s), ${counts.warnings} warning(s)`);
  }
  return hasErrors(problems) ? EXIT.content : EXIT.ok;
}
