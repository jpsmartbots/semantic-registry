import { resolveRoot } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface ServeModule {
  startServe(opts: {
    root: string;
    port?: number;
    host?: string;
    token?: string;
    watch?: boolean;
    mcp?: boolean;
    query?: boolean;
    db?: string;
  }): Promise<{
    mode: "http" | "mcp-stdio";
    url?: string;
    objects: number;
    fingerprint: string;
    watching: boolean;
  }>;
}

export type ServeCmdOpts = GlobalOpts & {
  port?: string;
  host?: string;
  token?: string;
  watch?: boolean;
  mcp?: boolean;
  query?: boolean;
  db?: string;
};

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

/**
 * Serve the registry to agents: deterministic semantic tools (bootstrap, define,
 * resolve_value, neighborhood, metric, search) over MCP (--mcp, stdio) or REST.
 */
export async function cmdServe(opts: ServeCmdOpts): Promise<void> {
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
  const host = opts.host ?? "127.0.0.1";
  const token = opts.token ?? process.env.REGISTRY_TOKEN ?? undefined;
  const started = await mod.startServe({
    root,
    port: opts.port ? Number(opts.port) : 7000,
    host,
    token: token || undefined,
    watch: opts.watch !== false,
    mcp: !!opts.mcp,
    query: !!opts.query,
    db: opts.db,
  });
  if (started.mode === "mcp-stdio") return; // stdio is the protocol channel; startServe logged to stderr

  line(`${pc.green("registry serve")} → ${pc.bold(started.url!)}   ${pc.dim(`(${started.objects} objects · ${started.fingerprint})`)}`);
  line(
    pc.dim(
      `${token ? "auth: bearer token required" : "auth: none"} · ${started.watching ? "auto-reload on file changes" : "reload: POST /api/reload"}`,
    ),
  );
  if (!LOOPBACK.has(host) && !token) {
    line(pc.yellow(`warning: listening on ${host} with no token — anyone on this network can read the registry. Set REGISTRY_TOKEN or --token.`));
  }
  line(pc.dim("REST: POST /api/tools/{bootstrap|define|resolve_value|neighborhood|metric|search} · GET /api/manifest"));
  line(pc.dim("MCP (any agent): claude mcp add semantic-registry -- registry serve --mcp   · Ctrl+C to stop."));
}
