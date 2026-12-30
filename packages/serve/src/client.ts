/**
 * Runtime client for a running `registry serve` (REST) — the `redis` to its
 * `redis-server`. Thin by design: every method is one POST to
 * /api/tools/<name>; the server does the deterministic resolution.
 */

export interface ContextClientOptions {
  /** Base URL of the server (default http://127.0.0.1:7000). */
  url?: string;
  /** Bearer token, if the server was started with --token / REGISTRY_TOKEN. */
  token?: string;
  /** Default scope for every call: an agent contract id, or explicit domains. */
  agent_id?: string;
  domains?: string[];
  /** Per-request timeout in ms (default 5000). */
  timeoutMs?: number;
  /** Override fetch (tests, custom agents). Defaults to the global fetch. */
  fetch?: typeof fetch;
}

/** The server wraps every tool result with provenance of the snapshot that answered. */
export interface Envelope<T> {
  registry_version: string;
  org: string;
  served_at: string;
  scope: string[];
  result: T;
}

export interface ScopeOpts {
  agent_id?: string;
  domains?: string[];
}

export class ContextServerError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ContextServerError";
  }
}

export class ContextClient {
  readonly url: string;
  private readonly token?: string;
  private readonly scope: ScopeOpts;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: ContextClientOptions = {}) {
    this.url = (opts.url ?? "http://127.0.0.1:7000").replace(/\/+$/, "");
    this.token = opts.token;
    this.scope = { agent_id: opts.agent_id, domains: opts.domains };
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.fetchImpl = opts.fetch ?? fetch;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "content-type": "application/json" };
    if (this.token) h.authorization = `Bearer ${this.token}`;
    return h;
  }

  private async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${this.url}${path}`, {
      method,
      headers: this.headers(),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    if (!res.ok) {
      const msg = (json as { error?: string } | undefined)?.error ?? text ?? res.statusText;
      throw new ContextServerError(res.status, `${path} → ${res.status}: ${msg}`);
    }
    return json as T;
  }

  /** Call any tool by name; returns the full envelope (with registry_version). */
  call<T = unknown>(tool: string, params: object = {}): Promise<Envelope<T>> {
    return this.request<Envelope<T>>("POST", `/api/tools/${tool}`, { ...this.scope, ...params });
  }

  /** Liveness + the fingerprint of the snapshot currently being served. */
  health(): Promise<{ ok: boolean; registry_version: string }> {
    return this.request("GET", "/healthz");
  }

  manifest(): Promise<Envelope<Record<string, unknown>>> {
    return this.request("GET", "/api/manifest");
  }

  /** Context pack for an agent session: ontology, hot terms in full, index of the rest. */
  bootstrap(opts: ScopeOpts & { hot_terms?: number } = {}) {
    return this.call("bootstrap", opts);
  }

  /** Governed definition of a term/entity/rule/metric (candidates on ambiguity, never a guess). */
  define(term: string, opts: ScopeOpts = {}) {
    return this.call("define", { ...opts, term });
  }

  /** Canonicalize a raw value through the governed value set of `field`. */
  resolveValue(field: string, value: string, opts: ScopeOpts = {}) {
    return this.call("resolve_value", { ...opts, field, value });
  }

  /** Knowledge-graph subgraph around an entity plus the objects attached to it. */
  neighborhood(entity: string, opts: ScopeOpts & { depth?: number; kinds?: string[] } = {}) {
    return this.call("neighborhood", { ...opts, entity });
  }

  /** Governed metric definition + physical binding. */
  metric(name: string, opts: ScopeOpts = {}) {
    return this.call("metric", { ...opts, metric: name });
  }

  /** Ranked lexical candidates over labels/synonyms/ids/definitions. */
  search(query: string, opts: ScopeOpts & { types?: string[]; limit?: number } = {}) {
    return this.call("search", { ...opts, query });
  }

  /** Read-only SQL via the server's optional `--query` tool. */
  query(sql: string, opts: { derived_from?: string[]; limit?: number } = {}) {
    return this.call("query", { ...opts, sql });
  }

  /** Ask the server to rebuild its snapshot now (it also auto-reloads on file changes). */
  reload(): Promise<{ ok: boolean; registry_version: string; loaded_at: string }> {
    return this.request("POST", "/api/reload");
  }
}
