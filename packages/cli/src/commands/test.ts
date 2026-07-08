import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { parseGoldenSuite, runGolden } from "@smartbots/registry-core";
import type { GoldenCase } from "@smartbots/registry-core";
import { ADAPTERS, loadContext } from "../context.js";
import type { CliContext } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc, printJson } from "../output.js";
import type { GlobalOpts } from "../output.js";

const GOLDEN_DIR = join("tests", "golden");

function findGoldenFiles(root: string): string[] {
  const dir = join(root, GOLDEN_DIR);
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d)) {
      const full = join(d, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.ya?ml$/.test(entry)) out.push(full);
    }
  };
  walk(dir);
  return out.sort();
}

/** Build a map of object id -> published Claude text, so golden checks run against real output. */
function buildCorpus(ctx: CliContext): Map<string, string> | undefined {
  const claude = ADAPTERS.claude!;
  const artifacts = claude.generate(ctx.loaded.objects, {
    config: ctx.loaded.config,
    options: {},
  });
  const byDomain = new Map<string, string>();
  for (const a of artifacts) {
    if (a.path.endsWith(".context.md")) byDomain.set(a.path.replace(".context.md", ""), a.content);
  }
  const byId = new Map<string, string>();
  for (const o of ctx.loaded.objects) {
    const text = byDomain.get(o.domain);
    if (text) byId.set(o.id, text);
  }
  return byId.size ? byId : undefined;
}

export function cmdTest(opts: GlobalOpts): number {
  const ctx = loadContext(opts);
  const files = findGoldenFiles(ctx.root);
  const cases: GoldenCase[] = [];
  for (const f of files) {
    try {
      cases.push(...parseGoldenSuite(parseYaml(readFileSync(f, "utf8"))));
    } catch (err) {
      throw new CliError(`Invalid golden file ${f}: ${(err as Error).message}`, EXIT.config);
    }
  }

  const corpusById = buildCorpus(ctx);
  let results = runGolden(ctx.loaded, cases, { corpusById });
  if (opts.domain) {
    results = results.filter((r) => ctx.loaded.index.get(r.object)?.domain === opts.domain);
  }
  const failed = results.filter((r) => !r.passed);

  if (opts.json) {
    printJson({ ok: failed.length === 0, total: results.length, failed: failed.length, results });
    return failed.length ? EXIT.content : EXIT.ok;
  }

  if (results.length === 0) {
    line(pc.dim("No golden cases found under tests/golden/."));
    return EXIT.ok;
  }
  for (const r of results) {
    const mark = r.passed ? pc.green("PASS") : pc.red("FAIL");
    line(`${mark} ${r.question} ${pc.dim(`[${r.object}]`)}`);
    for (const f of r.failures) line(`     ${pc.red("·")} ${f}`);
  }
  line("");
  line(`${results.length - failed.length}/${results.length} passed`);
  return failed.length ? EXIT.content : EXIT.ok;
}
