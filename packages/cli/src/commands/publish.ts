import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  buildManifest,
  hasErrors,
  validateRegistry,
  writeManifest,
} from "@smartbots/registry-core";
import { loadContext, selectedAdapters } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

const DIST_DIR = "dist";

export function cmdPublish(opts: GlobalOpts): number {
  const ctx = loadContext(opts);

  const problems = validateRegistry(ctx.loaded, ctx.manifest);
  if (hasErrors(problems)) {
    throw new CliError(
      "Registry has validation errors — fix them (`registry validate`) before publishing.",
      EXIT.content,
    );
  }

  const adapters = selectedAdapters(ctx, opts);
  if (adapters.length === 0) {
    throw new CliError("No adapters enabled in adapters.config.yaml", EXIT.config);
  }

  const summary: { target: string; files: string[] }[] = [];
  for (const adapter of adapters) {
    const options = (ctx.loaded.adapters.adapters[adapter.name]?.options ?? {}) as Record<string, unknown>;
    const artifacts = adapter.generate(ctx.loaded.objects, { config: ctx.loaded.config, options });
    const files: string[] = [];
    for (const a of artifacts) {
      const rel = join(DIST_DIR, adapter.name, a.path);
      files.push(rel);
      if (!opts.dryRun) {
        const abs = join(ctx.root, rel);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, a.content);
      }
    }
    summary.push({ target: adapter.name, files });
  }

  if (!opts.dryRun) {
    writeManifest(ctx.root, buildManifest(ctx.loaded.objects));
  }

  if (opts.json) {
    printJson({ published: !opts.dryRun, dryRun: !!opts.dryRun, targets: summary });
    return EXIT.ok;
  }

  const verb = opts.dryRun ? pc.yellow("would write") : pc.green("wrote");
  for (const t of summary) {
    line(pc.bold(t.target));
    for (const f of t.files) line(`  ${verb} ${f}`);
  }
  line("");
  const count = summary.reduce((n, t) => n + t.files.length, 0);
  line(
    opts.dryRun
      ? pc.dim(`dry run — ${count} artifact(s) would be written, manifest unchanged`)
      : `published ${count} artifact(s); manifest updated`,
  );
  return EXIT.ok;
}
