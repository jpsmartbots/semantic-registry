export interface DatabricksClientOptions {
  host: string;
  warehouseId: string;
  token: string;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Poll interval (ms) while a statement is still running. */
  pollMs?: number;
}

export interface QueryResult {
  columns: string[];
  rows: string[][];
}

interface StatementResponse {
  statement_id?: string;
  status?: { state?: string; error?: { message?: string } };
  manifest?: { schema?: { columns?: { name: string }[] } };
  result?: { data_array?: string[][] | null };
}

function normalizeHost(host: string): string {
  const h = host.replace(/\/+$/, "");
  return /^https?:\/\//.test(h) ? h : `https://${h}`;
}

const TERMINAL = new Set(["SUCCEEDED", "FAILED", "CANCELED", "CLOSED"]);

/**
 * Minimal Databricks SQL Statement Execution API client. No native deps — plain
 * HTTPS with a PAT + SQL warehouse. Runs a statement, polls to completion, and
 * returns columns + rows.
 */
export class DatabricksClient {
  private readonly base: string;
  private readonly warehouseId: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly pollMs: number;

  constructor(opts: DatabricksClientOptions) {
    this.base = normalizeHost(opts.host);
    this.warehouseId = opts.warehouseId;
    this.token = opts.token;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.pollMs = opts.pollMs ?? 700;
  }

  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.token}`, "content-type": "application/json" };
  }

  private async json(res: Response): Promise<StatementResponse> {
    if (!res.ok) {
      throw new Error(`Databricks API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
    return (await res.json()) as StatementResponse;
  }

  /**
   * Run a SQL statement and return its result set. Throws on statement failure.
   * `ctx.catalog`/`ctx.schema` set the session namespace for the statement — needed
   * because commands like `SHOW VIEWS IN <schema>` reject a cross-catalog reference.
   */
  async execute(statement: string, ctx?: { catalog?: string; schema?: string }): Promise<QueryResult> {
    const payload: Record<string, unknown> = {
      statement,
      warehouse_id: this.warehouseId,
      wait_timeout: "30s",
      on_wait_timeout: "CONTINUE",
      disposition: "INLINE",
      format: "JSON_ARRAY",
    };
    if (ctx?.catalog) payload.catalog = ctx.catalog;
    if (ctx?.schema) payload.schema = ctx.schema;

    let body = await this.json(
      await this.fetchImpl(`${this.base}/api/2.0/sql/statements`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(payload),
      }),
    );

    while (!TERMINAL.has(body.status?.state ?? "")) {
      await new Promise((r) => setTimeout(r, this.pollMs));
      body = await this.json(
        await this.fetchImpl(`${this.base}/api/2.0/sql/statements/${body.statement_id}`, {
          headers: this.headers(),
        }),
      );
    }

    if (body.status?.state !== "SUCCEEDED") {
      const msg = body.status?.error?.message ?? body.status?.state ?? "unknown error";
      throw new Error(`Databricks statement failed: ${msg}`);
    }

    return {
      columns: (body.manifest?.schema?.columns ?? []).map((c) => c.name),
      rows: body.result?.data_array ?? [],
    };
  }

  /** Lightweight connectivity check. */
  async ping(): Promise<boolean> {
    const r = await this.execute("SELECT 1");
    return r.rows.length > 0;
  }
}
