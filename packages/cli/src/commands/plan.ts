import { plan, hasChanges } from "@smartbots/registry-core";
import type { ChangeEntry } from "@smartbots/registry-core";
import { loadContext } from "../context.js";
import { EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

function sign(c: ChangeEntry): string {
  if (c.level === "new") return pc.green("+");
  if (c.level === "removed") return pc.red("-");
  return pc.yellow("~");
}

function describe(c: ChangeEntry): string {
  const range = c.from && c.to ? `${c.from} → ${c.to}` : (c.to ?? c.from ?? "");
  const level = c.breaking ? pc.red(`(${c.level}, breaking)`) : pc.dim(`(${c.level})`);
  return `${sign(c)} ${c.id}  ${range} ${level}`;
}

export function cmdPlan(opts: GlobalOpts): number {
  const { loaded, manifest } = loadContext(opts);
  const result = plan(loaded, manifest);

  if (opts.json) {
    printJson(result);
    return EXIT.ok;
  }

  if (!hasChanges(result)) {
    line(pc.dim("No changes to publish. Working tree matches the published manifest."));
    return EXIT.ok;
  }

  for (const c of [...result.added, ...result.changed, ...result.removed]) line(describe(c));
  line("");
  if (result.affectedObjects.length) {
    line(`Affected objects: ${result.affectedObjects.join(", ")}`);
  }
  if (result.affectedPlatforms.length) {
    line(`Affected platforms: ${result.affectedPlatforms.join(", ")}`);
  }
  const total = result.added.length + result.changed.length + result.removed.length;
  line("");
  line(
    `${total} change(s) · ${result.breakingCount} breaking · run \`registry publish\` to apply`,
  );
  if (result.breakingCount > 0) {
    line(pc.yellow("Breaking changes require steward + platform-owner approval before merge."));
  }
  return EXIT.ok;
}
