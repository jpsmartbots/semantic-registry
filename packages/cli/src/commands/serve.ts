import { resolveRoot } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface ServeModule {
  startServe(opts: { root: string; port?: number; mcp?: boolean; query?: boolean; db?: string }): Promise<{
    mode: "http" | "mcp-stdio";
    url?: string;
    objects: number;
    fingerprint: string;
  }>;
}

/**
 * Serve the registry to agents: deterministic semantic tools (bootstrap, define,
 * resolve_value, neighborhood, metric, search) over MCP (--mcp, stdio) or REST.
 */
export async function cmdServe(opts: GlobalOpts & { port?: string; mcp?: boolean; query?: boolean; db?: string }): Promise<void> {
  const root = resolveRoot(opts);
  let mod: ServeModule;
  try {
    mod = (await import("@smartbots/registry-serve")) as unknown as ServeModule;
  } catch {
    throw new CliError(
      "The serving plane is not installed. Add @smartbots/registry-serve to your project.",
      EXIT.config,
    );
  }
  const started = await mod.startServe({
    root,
    port: opts.port ? Number(opts.port) : 7000,
    mcp: !!opts.mcp,
    query: !!opts.query,
    db: opts.db,
  });
  if (started.mode === "mcp-stdio") return; // stdio is the protocol channel; startServe logged to stderr

  line(`${pc.green("registry serve")} → ${pc.bold(started.url!)}   ${pc.dim(`(${started.objects} objects · ${started.fingerprint})`)}`);
  line(pc.dim("REST: POST /api/tools/{bootstrap|define|resolve_value|neighborhood|metric|search} · GET /api/manifest"));
  line(pc.dim("MCP (any agent): claude mcp add semantic-registry -- registry serve --mcp   · Ctrl+C to stop."));
}
