import { describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import { contextObjectSchema } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";
import { DatabricksClient } from "./client.js";
import { metricViewDDL, objectFromMetricView, parseMetricViewYaml } from "./metricview.js";

function metric(): ContextObject {
  return contextObjectSchema.parse({
    id: "metric.headcount",
    type: "metric",
    label: "Headcount",
    definition: "d",
    domain: "hr",
    owner: "HR",
    version: "1.2.0",
    effective_date: "2026-01-01",
    binding: {
      databricks: {
        source: "workspace.hr.fct_headcount",
        filter: "is_active = true",
        dimensions: [{ name: "Department", expr: "department" }],
        measures: [{ name: "Headcount", expr: "COUNT(DISTINCT employee_id)" }],
      },
    },
  });
}

// A trimmed but realistically-shaped SHOW CREATE for a metric view (joins +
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
    synonyms: [item, bakery item]
measures:
  - name: total_revenue
    expr: SUM(source.totalPrice)
    display_name: Total Revenue
    format:
      type: currency
      currency_code: USD
  - name: transaction_count
    expr: COUNT(source.transactionID)
    display_name: Transaction Count
$$`;

describe("metricViewDDL", () => {
  it("wraps the binding YAML in CREATE OR REPLACE ... WITH METRICS", () => {
    const ddl = metricViewDDL(metric(), "sandbox.registry_demo");
    expect(ddl).toContain("CREATE OR REPLACE VIEW `sandbox`.`registry_demo`.`headcount`");
    expect(ddl).toContain("WITH METRICS");
    const doc = parseYaml(/\$\$([\s\S]*?)\$\$/.exec(ddl)![1]!);
    expect(doc.source).toBe("workspace.hr.fct_headcount");
    expect(doc.measures[0].expr).toBe("COUNT(DISTINCT employee_id)");
  });

  it("refuses to deploy an object without measures", () => {
    const noBind = contextObjectSchema.parse({
      id: "metric.x", type: "metric", label: "X", definition: "d",
      domain: "hr", owner: "o", version: "1.0.0", effective_date: "2026-01-01",
    });
    expect(() => metricViewDDL(noBind, "s.s")).toThrow(/deployable/);
  });
});

describe("parseMetricViewYaml (lossless)", () => {
  it("preserves joins and dimension/measure metadata", () => {
    const doc = parseMetricViewYaml(REAL_SHOW_CREATE)!;
    expect(doc.source).toBe("samples.bakehouse.sales_transactions");
    expect((doc.joins as unknown[]).length).toBe(1);
    expect((doc.measures as { name: string }[]).map((m) => m.name)).toEqual([
      "total_revenue",
      "transaction_count",
    ]);
    const rev = (doc.measures as { display_name?: string; format?: unknown }[])[0]!;
    expect(rev.display_name).toBe("Total Revenue");
    expect(rev.format).toBeDefined();
  });

  it("returns null for a plain (non-metric) view", () => {
    expect(parseMetricViewYaml("CREATE VIEW a.b.c AS SELECT 1")).toBeNull();
  });
});

describe("objectFromMetricView", () => {
  it("uses the view comment as the definition and preserves the full binding", () => {
    const doc = parseMetricViewYaml(REAL_SHOW_CREATE)!;
    const obj = objectFromMetricView({ viewName: "bakehouse_metrics", domain: "sales", doc, from: "workspace.demo" });
    expect(obj.id).toBe("metric.bakehouse_metrics");
    expect(obj.status).toBe("draft");
    expect(obj.definition).toBe("Bakehouse franchise sales metrics");
    expect(obj.provenance?.[0]?.source).toBe("databricks:workspace.demo");
    const b = obj.binding!.databricks!;
    expect(b.measures.length).toBe(2);
    expect(b.joins?.length).toBe(1);
    // round-trips back out losslessly (display_name + format survive)
    const doc2 = parseYaml(/\$\$([\s\S]*?)\$\$/.exec(metricViewDDL(obj, "sb.demo"))![1]!);
    expect(doc2.measures[0].display_name).toBe("Total Revenue");
    expect(doc2.joins[0].name).toBe("customers");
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
