import { describe, expect, it } from "vitest";
import type { DatabricksClient, QueryResult } from "./client.js";
import { classifyRole, parseTopK, profileScope, statsQuery } from "./profile.js";

describe("classifyRole", () => {
  it("classifies key / dimension / measure / attribute", () => {
    expect(classifyRole({ dataType: "bigint", distinctApprox: 1000 }, 1000, 100)).toBe("key");
    expect(classifyRole({ dataType: "string", distinctApprox: 4 }, 1000, 100)).toBe("dimension");
    expect(classifyRole({ dataType: "double", distinctApprox: 900 }, 1000, 100)).toBe("measure");
    expect(classifyRole({ dataType: "string", distinctApprox: 600 }, 1000, 100)).toBe("attribute");
  });
});

describe("SQL builders", () => {
  it("builds a stats query with approx distinct + numeric stats + folded top-K", () => {
    const q = statsQuery(
      "`c`.`s`.`t`",
      [
        { name: "region", dataType: "string" },
        { name: "amount", dataType: "double" },
      ],
      10,
    );
    expect(q).toContain("APPROX_COUNT_DISTINCT(`region`) AS `region__dc`");
    expect(q).toContain("CAST(AVG(`amount`) AS STRING) AS `amount__avg`");
    expect(q).toContain("to_json(approx_top_k(`region`, 10)) AS `region__tk`");
  });
});

describe("parseTopK", () => {
  it("parses named item/count structs", () => {
    expect(parseTopK('[{"item":"EMEA","count":400},{"item":"NA","count":350}]')).toEqual([
      { value: "EMEA", count: 400 },
      { value: "NA", count: 350 },
    ]);
  });
  it("falls back to positional fields and drops null items", () => {
    expect(parseTopK('[{"col1":"APAC","col2":250},{"col1":null,"col2":9}]')).toEqual([
      { value: "APAC", count: 250 },
    ]);
  });
  it("returns [] for missing or malformed input", () => {
    expect(parseTopK(undefined)).toEqual([]);
    expect(parseTopK("not json")).toEqual([]);
  });
});

function mockClient(): DatabricksClient {
  const execute = async (sql: string): Promise<QueryResult> => {
    if (sql.includes("information_schema.tables")) {
      return { columns: ["table_name", "comment"], rows: [["sales", "Sales fact"]] };
    }
    if (sql.includes("information_schema.columns")) {
      return {
        columns: ["column_name", "full_data_type", "comment", "is_nullable"],
        rows: [
          ["id", "bigint", "Surrogate key", "NO"],
          ["region", "string", "Sales region", "YES"],
          ["amount", "double", "Order amount", "YES"],
          ["notes", "string", null, "YES"],
        ],
      };
    }
    if (sql.startsWith("SELECT COUNT(*) AS `__rows`")) {
      const regionTk = '[{"item":"EMEA","count":400},{"item":"NA","count":350},{"item":"APAC","count":250}]';
      return {
        columns: [
          "__rows",
          "id__dc", "id__nn", "id__min", "id__max", "id__avg", "id__tk",
          "region__dc", "region__nn", "region__tk",
          "amount__dc", "amount__nn", "amount__min", "amount__max", "amount__avg", "amount__tk",
          "notes__dc", "notes__nn", "notes__tk",
        ],
        rows: [[
          "1000",
          "1000", "1000", "1", "1000", "500", "[]",
          "3", "1000", regionTk,
          "900", "1000", "1.5", "999.9", "250.4", "[]",
          "600", "1000", "[]",
        ]],
      };
    }
    return { columns: [], rows: [] };
  };
  return { execute } as unknown as DatabricksClient;
}

describe("profileScope", () => {
  it("profiles a schema: roles + a value set for the low-cardinality dimension", async () => {
    const report = await profileScope(mockClient(), { catalog: "main", schema: "sales" });
    expect(report.source).toBe("main.sales");
    expect(report.tables.length).toBe(1);
    const cols = Object.fromEntries(report.tables[0]!.columns.map((c) => [c.name, c]));

    expect(cols.id!.role).toBe("key");
    expect(cols.region!.role).toBe("dimension");
    expect(cols.amount!.role).toBe("measure");
    expect(cols.notes!.role).toBe("attribute");

    // the dimension gets a value set; the measure gets numeric stats
    expect(cols.region!.values!.map((v) => v.value)).toEqual(["EMEA", "NA", "APAC"]);
    expect(cols.amount!.values).toBeUndefined();
    expect(cols.amount!.numeric?.avg).toBe("250.4");
    // non-dimension columns are not value-profiled by default
    expect(cols.notes!.values).toBeUndefined();
  });
});
