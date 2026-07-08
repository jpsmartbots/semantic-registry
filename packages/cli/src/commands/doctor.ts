import { SCHEMA_VERSION, validateRegistry } from "@smartbots/registry-core";
import { ADAPTERS, loadContext } from "../context.js";
import { EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export function cmdDoctor(opts: GlobalOpts): number {
  const ctx = loadContext(opts);
  const checks: Check[] = [];

  const configOk = !ctx.loaded.problems.some((p) => p.code === "config");
  checks.push({
    name: "config",
    ok: configOk,
    detail: configOk ? `org '${ctx.loaded.config.org}', ${ctx.loaded.objects.length} objects` : "registry.config.yaml invalid",
  });

  const schemaOk = ctx.loaded.config.schema_version === SCHEMA_VERSION;
  checks.push({
    name: "schema version",
    ok: schemaOk,
    detail: `config=${ctx.loaded.config.schema_version}, framework=${SCHEMA_VERSION}`,
  });

  const enabled = Object.entries(ctx.loaded.adapters.adapters).filter(([, v]) => v.enabled);
  const missing = enabled.filter(([name]) => !ADAPTERS[name]).map(([name]) => name);
  const adaptersOk = enabled.length > 0 && missing.length === 0;
  checks.push({
    name: "adapters",
    ok: adaptersOk,
    detail:
      enabled.length === 0
        ? "no adapters enabled"
        : missing.length
          ? `no implementation for: ${missing.join(", ")}`
          : `enabled: ${enabled.map(([n]) => n).join(", ")}`,
  });

  const problems = validateRegistry(ctx.loaded, ctx.manifest);
  const orphans = problems.filter((p) => p.code === "orphaned-ref");
  const refsOk = orphans.length === 0;
  checks.push({
    name: "references",
    ok: refsOk,
    detail: refsOk ? "all references resolve" : `${orphans.length} orphaned reference(s)`,
  });

  const allOk = checks.every((c) => c.ok);
  if (opts.json) {
    printJson({ ok: allOk, checks });
    return allOk ? EXIT.ok : EXIT.config;
  }

  for (const c of checks) {
    const mark = c.ok ? pc.green("✓") : pc.red("✗");
    line(`${mark} ${c.name.padEnd(16)} ${pc.dim(c.detail)}`);
  }
  return allOk ? EXIT.ok : EXIT.config;
}
