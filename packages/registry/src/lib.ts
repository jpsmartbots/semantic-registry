/**
 * Programmatic API of @smartbots/registry — the two halves of the Redis analogy:
 *
 *   build time   `Registry`       create a registry folder and write governed objects
 *   run time     `registry serve` the context engine (CLI, or `registry.serve()` here)
 *   run time     `ContextClient`  look context up from an agent or any program
 */
import { Registry as CoreRegistry } from "@smartbots/registry-core";
import { startServe } from "@smartbots/registry-serve";
import type { ServeOptions, StartedServe } from "@smartbots/registry-serve";
import { scaffoldRegistry } from "../../cli/src/scaffold.js";
import type { ScaffoldOptions } from "../../cli/src/scaffold.js";

export class Registry extends CoreRegistry {
  /** Create a new registry folder from the bundled template and open it. */
  static init(dir: string, opts: ScaffoldOptions = {}): Registry {
    return new Registry(scaffoldRegistry(dir, opts).root);
  }

  /** Open an existing registry folder. */
  static override open(root: string): Registry {
    return new Registry(root);
  }

  /** Start the context engine over this registry (same as `registry serve`). */
  serve(opts: Omit<ServeOptions, "root"> = {}): Promise<StartedServe> {
    return startServe({ ...opts, root: this.root });
  }
}

export { ContextClient, ContextServerError } from "@smartbots/registry-serve";
export type { ContextClientOptions, Envelope, ServeOptions, StartedServe } from "@smartbots/registry-serve";
export type {
  ContextObject,
  ContextObjectInput,
  ObjectSpec,
  ObjectType,
  Problem,
  ValidationReport,
  WrittenObject,
} from "@smartbots/registry-core";
export type { ScaffoldOptions } from "../../cli/src/scaffold.js";
