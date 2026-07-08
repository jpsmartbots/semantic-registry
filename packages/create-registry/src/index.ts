#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pc from "picocolors";

interface Args {
  dir?: string;
  org?: string;
  yes: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { yes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--yes" || a === "-y") args.yes = true;
    else if (a === "--org") args.org = argv[++i];
    else if (!a.startsWith("-") && !args.dir) args.dir = a;
  }
  return args;
}

/** Locate the bundled template dir (packaged) or the repo-root template (dev). */
function resolveTemplateDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "..", "template"), // packaged: dist/../template
    join(here, "..", "..", "..", "templates", "default"), // dev: repo root
  ];
  for (const c of candidates) {
    if (existsSync(join(c, "registry.config.yaml"))) return c;
  }
  throw new Error("Could not locate the registry template directory.");
}

function toPkgName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "semantic-registry";
}

function applyPlaceholders(content: string, org: string, pkgName: string): string {
  return content.replaceAll("__ORG__", org).replaceAll("__PKG_NAME__", pkgName);
}

function copyTree(src: string, dest: string, org: string, pkgName: string): number {
  let count = 0;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const from = join(src, entry);
    const to = join(dest, entry);
    if (statSync(from).isDirectory()) {
      count += copyTree(from, to, org, pkgName);
    } else {
      writeFileSync(to, applyPlaceholders(readFileSync(from, "utf8"), org, pkgName));
      count++;
    }
  }
  return count;
}

function isEmptyDir(dir: string): boolean {
  return !existsSync(dir) || readdirSync(dir).length === 0;
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  if (!args.dir) {
    process.stderr.write("usage: create-smartbots-registry <dir> [--org <name>] [--yes]\n");
    return 2;
  }
  const target = resolve(process.cwd(), args.dir);
  const org = args.org ?? basename(target);
  const pkgName = toPkgName(basename(target));

  if (!isEmptyDir(target) && !args.yes) {
    process.stderr.write(
      pc.red(`error: ${target} is not empty. Re-run with --yes to scaffold anyway.\n`),
    );
    return 2;
  }

  const template = resolveTemplateDir();
  const files = copyTree(template, target, org, pkgName);

  process.stdout.write(
    [
      pc.green(`\n✓ Created ${pkgName} in ${target}`),
      pc.dim(`  ${files} files · org "${org}"`),
      "",
      "Next steps:",
      pc.bold(`  cd ${args.dir}`),
      "  pnpm install",
      "  registry doctor",
      "  registry new term active_employee --domain hr",
      "",
    ].join("\n"),
  );
  return 0;
}

process.exitCode = main();
