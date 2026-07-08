import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { parse as parseYaml } from "yaml";
import { adaptersConfigSchema, registryConfigSchema } from "./config.js";
import type { AdaptersConfig, RegistryConfig } from "./config.js";
import { contextObjectSchema } from "./schema.js";
import type { ContextObject } from "./schema.js";
import type { Problem } from "./problems.js";

export const REGISTRY_CONFIG_FILE = "registry.config.yaml";
export const ADAPTERS_CONFIG_FILE = "adapters.config.yaml";
export const DOMAINS_DIR = "domains";

export interface LoadedRegistry {
  root: string;
  config: RegistryConfig;
  adapters: AdaptersConfig;
  objects: ContextObject[];
  /** id -> object, for fast lookup. */
  index: Map<string, ContextObject>;
  /** id -> source file (relative to root). */
  files: Map<string, string>;
  /** Load-time problems (missing config, YAML/schema errors on individual files). */
  problems: Problem[];
}

/** Walk up from `startDir` looking for a registry root (contains the config file). */
export function findRegistryRoot(startDir: string): string | null {
  let dir = startDir;
  for (;;) {
    if (existsSync(join(dir, REGISTRY_CONFIG_FILE))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function readYamlFile(path: string): unknown {
  return parseYaml(readFileSync(path, "utf8"));
}

function walkYamlFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkYamlFiles(full));
    else if (/\.ya?ml$/.test(entry)) out.push(full);
  }
  return out;
}

/**
 * Load a registry from its root directory. Returns partial results plus a list
 * of load-time problems rather than throwing, so callers (CLI/UI) can report
 * everything at once. Config errors are fatal (empty objects); per-file errors
 * skip that file.
 */
export function loadRegistry(root: string): LoadedRegistry {
  const problems: Problem[] = [];
  const objects: ContextObject[] = [];
  const index = new Map<string, ContextObject>();
  const files = new Map<string, string>();

  const configPath = join(root, REGISTRY_CONFIG_FILE);
  let config: RegistryConfig;
  try {
    config = registryConfigSchema.parse(readYamlFile(configPath));
  } catch (err) {
    problems.push({
      severity: "error",
      code: "config",
      message: `Invalid ${REGISTRY_CONFIG_FILE}: ${describeError(err)}`,
      file: REGISTRY_CONFIG_FILE,
    });
    config = registryConfigSchema.parse({ org: "unknown" });
    return { root, config, adapters: { adapters: {} }, objects, index, files, problems };
  }

  let adapters: AdaptersConfig = { adapters: {} };
  const adaptersPath = join(root, ADAPTERS_CONFIG_FILE);
  if (existsSync(adaptersPath)) {
    try {
      adapters = adaptersConfigSchema.parse(readYamlFile(adaptersPath));
    } catch (err) {
      problems.push({
        severity: "error",
        code: "config",
        message: `Invalid ${ADAPTERS_CONFIG_FILE}: ${describeError(err)}`,
        file: ADAPTERS_CONFIG_FILE,
      });
    }
  }

  for (const abs of walkYamlFiles(join(root, DOMAINS_DIR))) {
    const rel = relative(root, abs);
    let raw: unknown;
    try {
      raw = readYamlFile(abs);
    } catch (err) {
      problems.push({ severity: "error", code: "yaml", message: describeError(err), file: rel });
      continue;
    }
    const parsed = contextObjectSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        problems.push({
          severity: "error",
          code: "schema",
          message: `${issue.path.join(".") || "(root)"}: ${issue.message}`,
          file: rel,
        });
      }
      continue;
    }
    const obj = parsed.data;
    if (index.has(obj.id)) {
      problems.push({
        severity: "error",
        code: "duplicate-id",
        message: `Duplicate id '${obj.id}' (also in ${files.get(obj.id)})`,
        objectId: obj.id,
        file: rel,
      });
      continue;
    }
    objects.push(obj);
    index.set(obj.id, obj);
    files.set(obj.id, rel);
  }

  objects.sort((a, b) => a.id.localeCompare(b.id));
  return { root, config, adapters, objects, index, files, problems };
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
