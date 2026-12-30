import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { registryConfigSchema } from "./config.js";
import type { RegistryConfig } from "./config.js";
import { loadRegistry, REGISTRY_CONFIG_FILE } from "./load.js";
import type { LoadedRegistry } from "./load.js";
import { idFor, objectRelPath, slugFromName } from "./paths.js";
import { hasErrors } from "./problems.js";
import type { Problem } from "./problems.js";
import { contextObjectSchema } from "./schema.js";
import type { ContextObject, ContextObjectInput, ObjectType } from "./schema.js";
import { stringifyObject } from "./serialize.js";
import { validateRegistry } from "./validate.js";

/**
 * What a program passes to `Registry.add`: a context object with build-time
 * conveniences — `name` instead of a full `id`, and defaults for the
 * bookkeeping fields (version 0.1.0, today's effective_date, status draft).
 */
export type ObjectSpec = Omit<ContextObjectInput, "id" | "version" | "effective_date" | "status" | "label"> & {
  /** Full id (`term.active_employee`) — or give `name` and let the type prefix it. */
  id?: string;
  /** snake_case name, e.g. `active_employee`; the id becomes `<prefix>.<name>`. */
  name?: string;
  /** Defaults to the name title-cased ("Active Employee"). */
  label?: string;
  version?: string;
  effective_date?: string;
  status?: ContextObjectInput["status"];
};

export interface WrittenObject {
  id: string;
  /** Path of the YAML file, relative to the registry root. */
  file: string;
  object: ContextObject;
}

export interface ValidationReport {
  ok: boolean;
  problems: Problem[];
}

const DOMAIN_RE = /^[a-z0-9_]+$/;

function titleCase(slug: string): string {
  return slug
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Programmatic authoring over a registry folder — the build-time half of the
 * "Redis" story (`registry serve` is the runtime half). Every write lands as a
 * YAML file under `domains/`, exactly as `registry new` would create it, so the
 * result is still reviewed in git and picked up live by a running server.
 */
export class Registry {
  readonly root: string;

  constructor(root: string) {
    if (!existsSync(join(root, REGISTRY_CONFIG_FILE))) {
      throw new Error(`Not a registry: no ${REGISTRY_CONFIG_FILE} in ${root}`);
    }
    this.root = root;
  }

  /** Open an existing registry folder. */
  static open(root: string): Registry {
    return new Registry(root);
  }

  /** Parsed registry.config.yaml. */
  config(): RegistryConfig {
    return registryConfigSchema.parse(parseYaml(readFileSync(join(this.root, REGISTRY_CONFIG_FILE), "utf8")) ?? {});
  }

  /** Declare a domain in registry.config.yaml (no-op if already declared). */
  addDomain(domain: string): this {
    if (!DOMAIN_RE.test(domain)) {
      throw new Error(`invalid domain '${domain}' (use lowercase letters, digits, underscores)`);
    }
    const path = join(this.root, REGISTRY_CONFIG_FILE);
    const doc = (parseYaml(readFileSync(path, "utf8")) ?? {}) as { domains?: string[] };
    const domains = new Set(Array.isArray(doc.domains) ? doc.domains : []);
    if (!domains.has(domain)) {
      domains.add(domain);
      doc.domains = [...domains].sort();
      writeFileSync(path, stringifyYaml(doc));
    }
    return this;
  }

  /** Load every object (with load-time problems). */
  load(): LoadedRegistry {
    return loadRegistry(this.root);
  }

  /** All objects, optionally filtered by type and/or domain. */
  list(filter: { type?: ObjectType; domain?: string } = {}): ContextObject[] {
    return this.load().objects.filter(
      (o) => (!filter.type || o.type === filter.type) && (!filter.domain || o.domain === filter.domain),
    );
  }

  /** One object by id, or undefined. */
  get(id: string): ContextObject | undefined {
    return this.load().index.get(id);
  }

  /** Where an object of this type/domain/slug lives, relative to the root. */
  pathFor(type: ObjectType, domain: string, slug: string): string {
    return objectRelPath(domain, type, slug);
  }

  /** Resolve a spec to a schema-valid object (defaults applied). Throws on a bad spec. */
  private resolve(spec: ObjectSpec): ContextObject {
    const { name, ...rest } = spec;
    const slug = name ? slugFromName(name) : spec.id ? spec.id.split(".").slice(1).join(".") : undefined;
    if (!slug) throw new Error("add(): give `name` (snake_case) or a full `id`");
    const id = spec.id ?? idFor(spec.type, slug);
    const input: ContextObjectInput = {
      ...rest,
      id,
      label: spec.label ?? titleCase(slug),
      version: spec.version ?? "0.1.0",
      effective_date: spec.effective_date ?? new Date().toISOString().slice(0, 10),
      status: spec.status ?? "draft",
    };
    const parsed = contextObjectSchema.safeParse(input);
    if (!parsed.success) {
      const why = parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
      throw new Error(`invalid object '${id}': ${why}`);
    }
    return parsed.data;
  }

  private write(obj: ContextObject): WrittenObject {
    const file = objectRelPath(obj.domain, obj.type, obj.id.split(".").slice(1).join("."));
    const abs = join(this.root, file);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, stringifyObject(obj));
    return { id: obj.id, file, object: obj };
  }

  /** Create a new object. Throws if an object with that id already exists. */
  add(spec: ObjectSpec): WrittenObject {
    const obj = this.resolve(spec);
    if (this.get(obj.id)) throw new Error(`object '${obj.id}' already exists (use upsert to overwrite)`);
    return this.write(obj);
  }

  /** Create or overwrite an object with the same id. */
  upsert(spec: ObjectSpec): WrittenObject {
    const obj = this.resolve(spec);
    const existing = this.load().files.get(obj.id);
    if (existing) rmSync(join(this.root, existing), { force: true }); // may move if domain changed
    return this.write(obj);
  }

  /** Delete an object's file. Returns false if it did not exist. */
  remove(id: string): boolean {
    const file = this.load().files.get(id);
    if (!file) return false;
    rmSync(join(this.root, file), { force: true });
    return true;
  }

  /** Full validation (schema, references, domains, versions). `ok` = no errors. */
  validate(): ValidationReport {
    const problems = validateRegistry(this.load());
    return { ok: !hasErrors(problems), problems };
  }
}
