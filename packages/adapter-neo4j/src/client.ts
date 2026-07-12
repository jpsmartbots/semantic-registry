export interface Neo4jClientOptions {
  host: string;
  database?: string;
  user: string;
  password: string;
  fetchImpl?: typeof fetch;
}

export interface CypherResult {
  columns: string[];
  rows: unknown[][];
}

interface TxResponse {
  results?: { columns?: string[]; data?: { row?: unknown[] }[] }[];
  errors?: { code?: string; message?: string }[];
}

function normalizeHost(host: string): string {
  const h = host.replace(/\/+$/, "");
  return /^https?:\/\//.test(h) ? h : `https://${h}`;
}

/**
 * Minimal Neo4j client over the HTTP transactional Cypher endpoint
 * (`POST /db/<db>/tx/commit`). No native/bolt dependency — plain HTTPS + basic auth.
 */
export class Neo4jClient {
  private readonly base: string;
  private readonly database: string;
  private readonly auth: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: Neo4jClientOptions) {
    this.base = normalizeHost(opts.host);
    this.database = opts.database ?? "neo4j";
    this.auth = "Basic " + Buffer.from(`${opts.user}:${opts.password}`).toString("base64");
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** Run one or more Cypher statements in a single committed transaction. */
  async run(statements: string | string[]): Promise<CypherResult[]> {
    const list = (Array.isArray(statements) ? statements : [statements]).filter((s) => s.trim());
    const res = await this.fetchImpl(`${this.base}/db/${this.database}/tx/commit`, {
      method: "POST",
      headers: { authorization: this.auth, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ statements: list.map((statement) => ({ statement })) }),
    });
    if (!res.ok) throw new Error(`Neo4j HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as TxResponse;
    if (body.errors && body.errors.length) {
      throw new Error(`Neo4j error: ${body.errors.map((e) => e.message ?? e.code).join("; ")}`);
    }
    return (body.results ?? []).map((r) => ({
      columns: r.columns ?? [],
      rows: (r.data ?? []).map((d) => d.row ?? []),
    }));
  }

  async ping(): Promise<boolean> {
    const r = await this.run("RETURN 1");
    return r[0]?.rows.length === 1;
  }
}
