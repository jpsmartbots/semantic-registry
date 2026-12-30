import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * npm strips `.gitignore` from published tarballs, so the packaged template
 * ships dotfiles that npm would drop under a `_` prefix and scaffolding restores them.
 */
const RENAMED_DOTFILES: Record<string, string> = { _gitignore: ".gitignore" };

const DOMAIN_RE = /^[a-z0-9_]+$/;

export interface ScaffoldOptions {
  /** Organization name (default: the directory's basename). */
  org?: string;
  /** Declare this domain in registry.config.yaml so `new`/`add` work immediately. */
  domain?: string;
  /** Scaffold into a non-empty directory. */
  force?: boolean;
}

export interface ScaffoldResult {
  root: string;
  org: string;
  package: string;
  domains: string[];
  files: number;
}

/** Locate the template: packaged next to dist/, or the repo-root template in dev. */
export function resolveTemplateDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "..", "template"), // packaged: <pkg>/dist/../template
    join(here, "..", "..", "..", "templates", "default"), // dev build: packages/cli/dist
    join(here, "..", "..", "..", "..", "templates", "default"), // dev source: packages/cli/src/commands
  ];
  for (const c of candidates) {
    if (existsSync(join(c, "registry.config.yaml"))) return c;
  }
  throw new Error("Could not locate the registry template directory.");
}

function toPkgName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "semantic-registry";
}

function copyTree(src: string, dest: string, org: string, pkgName: string): number {
  let count = 0;
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const from = join(src, entry);
    const to = join(dest, RENAMED_DOTFILES[entry] ?? entry);
    if (statSync(from).isDirectory()) {
      count += copyTree(from, to, org, pkgName);
    } else {
      const content = readFileSync(from, "utf8").replaceAll("__ORG__", org).replaceAll("__PKG_NAME__", pkgName);
      writeFileSync(to, content);
      count++;
    }
  }
  return count;
}

/** Create a new registry folder from the bundled template. Throws on a bad target. */
export function scaffoldRegistry(dir: string, opts: ScaffoldOptions = {}, cwd = process.cwd()): ScaffoldResult {
  const root = resolve(cwd, dir);
  const org = opts.org ?? basename(root);
  const pkgName = toPkgName(basename(root));

  if (existsSync(root) && readdirSync(root).length > 0 && !opts.force) {
    throw new Error(`${root} is not empty (use force to scaffold into it anyway)`);
  }
  if (opts.domain && !DOMAIN_RE.test(opts.domain)) {
    throw new Error(`invalid domain '${opts.domain}' (use lowercase letters, digits, underscores)`);
  }

  const files = copyTree(resolveTemplateDir(), root, org, pkgName);
  if (opts.domain) {
    const cfg = join(root, "registry.config.yaml");
    writeFileSync(cfg, readFileSync(cfg, "utf8").replace(/^domains:.*$/m, `domains: [${opts.domain}]`));
  }
  return { root, org, package: pkgName, domains: opts.domain ? [opts.domain] : [], files };
}
