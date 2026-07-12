import { describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import { DatabricksClient } from "./client.js";
import { assembleView, metricViewDDL, objectsFromMetricView, parseMetricViewYaml } from "./metricview.js";

// Trimmed but realistically-shaped SHOW CREATE for a metric view (joins + rich
// dimension/measure metadata), like Databricks' bakehouse_metrics.
const REAL_SHOW_CREATE = `CREATE VIEW workspace.demo.bakehouse_metrics (total_revenue COMMENT 'x')
COMMENT 'Bakehouse franchise sales metrics'
WITH METRICS
LANGUAGE YAML
AS $$
version: 1.1
source: samples.bakehouse.sales_transactions
joins:
  - name: customers
    source: samples.bakehouse.sales_customers
    "on": source.customerID = customers.customerID
comment: "Bakehouse franchise sales metrics"
dimensions:
  - name: product
    expr: source.product
    display_name: Product
measures:
  - name: total_revenue
    expr: SUM(source.totalPrice)
    display_name: Total Revenue
    format:
      type: currency
    synonyms: [revenue, sales]
  - name: transaction_count
    expr: COUNT(source.transactionID)
    display_name: Transaction Count
$$`;

describe("parseMetricViewYaml", () => {
  it("returns null for a plain (non-metric) view", () => {
    expect(parseMetricViewYaml("CREATE VIEW a.b.c AS SELECT 1")).toBeNull();
  });
});

describe("objectsFromMetricView (explode)", () => {
  it("produces one metric_view container + one metric per measure", () => {
    const doc = parseMetricViewYaml(REAL_SHOW_CREATE)!;
    const { view, metrics } = objectsFromMetricView({
      viewName: "bakehouse_metrics",
      domain: "sales",
      doc,
      from: "workspace.demo",
    });

    expect(view.id).toBe("view.bakehouse_metrics");
    expect(view.type).toBe("metric_view");
    expect(view.definition).toBe("Bakehouse franchise sales metrics");
    expect(view.binding?.databricks?.source).toBe("samples.bakehouse.sales_transactions");
    expect(view.binding?.databricks?.joins?.length).toBe(1);
    // container carries no measures
    expect((view.binding?.databricks as Record<string, unknown>).measures).toBeUndefined();

    expect(metrics.map((m) => m.id).sort()).toEqual(["metric.total_revenue", "metric.transaction_count"].sort());
    const rev = metrics.find((m) => m.id === "metric.total_revenue")!;
    expect(rev.label).toBe("Total Revenue");
    expect(rev.status).toBe("draft");
    expect(rev.synonyms).toEqual(["revenue", "sales"]);
    expect(rev.binding?.databricks?.view).toBe("view.bakehouse_metrics");
    expect(rev.binding?.databricks?.measure?.expr).toBe("SUM(source.totalPrice)");
    expect(rev.provenance?.[0]?.source).toBe("databricks:workspace.demo");
  });
});

describe("assembleView + metricViewDDL (reassemble)", () => {
  it("round-trips a view + members back into one lossless Metric View", () => {
    const doc = parseMetricViewYaml(REAL_SHOW_CREATE)!;
    const { view, metrics } = objectsFromMetricView({ viewName: "bakehouse_metrics", domain: "sales", doc, from: "x.y" });

    const spec = assembleView(view, metrics);
    expect(spec.source).toBe("samples.bakehouse.sales_transactions");
    expect((spec.joins as unknown[]).length).toBe(1);
    expect((spec.measures as { name: string }[]).map((m) => m.name).sort()).toEqual([
      "total_revenue",
      "transaction_count",
    ]);

    const ddl = metricViewDDL(view, metrics, "sandbox.demo");
    expect(ddl).toContain("CREATE OR REPLACE VIEW `sandbox`.`demo`.`bakehouse_metrics`");
    // join `on` key must be quoted so Databricks (YAML 1.1) doesn't read it as boolean
    expect(ddl).toContain('"on":');
    expect(ddl).not.toMatch(/^\s*on:/m);
    const parsed = parseYaml(/\$\$([\s\S]*?)\$\$/.exec(ddl)![1]!);
    expect(parsed.measures[0].display_name).toBeDefined();
    expect(parsed.joins[0].name).toBe("customers");
    expect(parsed.joins[0].on).toBe("source.customerID = customers.customerID");
  });

  it("refuses to deploy a view with no members", () => {
    const doc = parseMetricViewYaml(REAL_SHOW_CREATE)!;
    const { view } = objectsFromMetricView({ viewName: "v", domain: "d", doc, from: "x.y" });
    expect(() => metricViewDDL(view, [], "s.s")).toThrow(/deployable/);
  });
});

describe("DatabricksClient", () => {
  it("posts a statement with catalog/schema context, polls, and returns rows", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push(`${init?.method ?? "GET"} ${u}`);
      if (init?.method === "POST") {
        const body = JSON.parse(String(init!.body));
        expect(body.warehouse_id).toBe("wh1");
        expect(body.catalog).toBe("samples");
        expect(body.schema).toBe("bakehouse");
        expect((init!.headers as Record<string, string>).authorization).toBe("Bearer tok");
        return new Response(JSON.stringify({ statement_id: "s1", status: { state: "RUNNING" } }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          statement_id: "s1",
          status: { state: "SUCCEEDED" },
          manifest: { schema: { columns: [{ name: "one" }] } },
          result: { data_array: [["1"]] },
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const client = new DatabricksClient({ host: "example.databricks.com", warehouseId: "wh1", token: "tok", fetchImpl, pollMs: 1 });
    const res = await client.execute("SHOW VIEWS IN `bakehouse`", { catalog: "samples", schema: "bakehouse" });
    expect(res.columns).toEqual(["one"]);
    expect(res.rows).toEqual([["1"]]);
    expect(calls[0]).toBe("POST https://example.databricks.com/api/2.0/sql/statements");
    expect(calls[1]).toContain("GET https://example.databricks.com/api/2.0/sql/statements/s1");
  });

  it("throws when the statement fails", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ statement_id: "s", status: { state: "FAILED", error: { message: "boom" } } }), { status: 200 }),
    ) as unknown as typeof fetch;
    const client = new DatabricksClient({ host: "h", warehouseId: "w", token: "t", fetchImpl });
    await expect(client.execute("SELECT bad")).rejects.toThrow(/boom/);
  });
});
