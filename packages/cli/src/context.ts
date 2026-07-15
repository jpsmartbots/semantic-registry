import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import {
  findRegistryRoot,
  loadManifest,
  loadRegistry,
  REGISTRY_CONFIG_FILE,
} from "@smartbots/registry-core";
import type { Adapter, LoadedRegistry, PublishedManifest } from "@smartbots/registry-core";
import { claudeAdapter } from "@smartbots/adapter-claude";
import { databricksAdapter } from "@smartbots/adapter-databricks";
import { neo4jAdapter } from "@smartbots/adapter-neo4j";
import { gleanAdapter } from "@smartbots/adapter-glean";
import { CliError, EXIT } from "./errors.js";
import type { GlobalOpts } from "./output.js";

/** Built-in adapters, keyed by target name. */
export const ADAPTERS: Record<string, Adapter> = {
  claude: claudeAdapter,
  databricks: databricksAdapter,
  neo4j: neo4jAdapter,
  glean: gleanAdapter,
};

export interface CliContext {
  root: string;
  loaded: LoadedRegistry;
  manifest: PublishedManifest;
}

/** Resolve the registry root from `--config` (a dir) or by walking up from cwd. */
export function resolveRoot(opts: GlobalOpts, cwd = process.cwd()): string {
  if (opts.config) {
    const dir = isAbsolute(opts.config) ? opts.config : resolve(cwd, opts.config);
    if (!existsSync(join(dir, REGISTRY_CONFIG_FILE))) {
      throw new CliError(`No ${REGISTRY_CONFIG_FILE} found in ${dir}`, EXIT.config);
    }
    return dir;
  }
  const root = findRegistryRoot(cwd);
  if (!root) {
    throw new CliError(
      `Not inside a registry. No ${REGISTRY_CONFIG_FILE} found in this or any parent directory.`,
      EXIT.config,
    );
  }
  return root;
}

/** Load the full CLI context (root + registry + published manifest). */
export function loadContext(opts: GlobalOpts, cwd = process.cwd()): CliContext {
  const root = resolveRoot(opts, cwd);
  const loaded = loadRegistry(root);
  const manifest = loadManifest(root);
  return { root, loaded, manifest };
}

/** Resolve which adapters to run, honoring `--target` and `adapters.config.yaml`. */
export function selectedAdapters(ctx: CliContext, opts: GlobalOpts): Adapter[] {
  const configured = ctx.loaded.adapters.adapters;
  const names = Object.keys(configured).filter((n) => configured[n]!.enabled);
  const chosen = opts.target ? names.filter((n) => n === opts.target) : names;
  if (opts.target && !chosen.includes(opts.target)) {
    throw new CliError(
      `Adapter '${opts.target}' is not enabled in adapters.config.yaml`,
      EXIT.config,
    );
  }
  const adapters: Adapter[] = [];
  for (const name of chosen) {
    const adapter = ADAPTERS[name];
    if (!adapter) {
      throw new CliError(`Unknown adapter '${name}' (no built-in implementation)`, EXIT.config);
    }
    adapters.push(adapter);
  }
  return adapters;
}
