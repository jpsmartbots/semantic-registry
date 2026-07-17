import { cpSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../../../examples/org-hr");

let root: string;
let server: Server;
let base: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "reg-ui-"));
  cpSync(FIXTURE, root, { recursive: true });
  rmSync(join(root, ".smartbots"), { recursive: true, force: true });
  rmSync(join(root, "dist"), { recursive: true, force: true });
  const app = createApp(root);
  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server?.close();
});

async function get(path: string) {
  return fetch(base + path);
}
async function post(path: string, body: unknown) {
  return fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("registry-ui server", () => {
  it("serves the registry snapshot", async () => {
    const data = await (await get("/api/registry")).json();
    expect(data.config.org).toBe("Acme Corp");
    expect(data.objects.length).toBe(10);
    expect(data.problemCounts.errors).toBe(0);
  });

  it("serves the ontology graph (entity nodes + relationship edges)", async () => {
    const g = await (await get("/api/graph")).json();
    expect(g.nodes.map((n: { id: string }) => n.id)).toContain("entity.department");
    const reportsTo = g.edges.find((e: { id: string }) => e.id === "rel.reports_to");
    expect(reportsTo.subject).toBe("entity.employee");
    expect(reportsTo.object).toBe("entity.employee");
    expect(reportsTo.cardinality).toBe("many_to_one");
  });

  it("serves schema metadata", async () => {
    const data = await (await get("/api/schema")).json();
    expect(data.types).toContain("business_term");
    expect(data.idPrefixes.business_term).toBe("term");
    expect(data.platformSuggestions).toContain("claude");
  });

  it("returns an object with references and dependents", async () => {
    const data = await (await get("/api/objects/entity.employee")).json();
    expect(data.object.label).toBe("Employee");
    expect(data.referencedBy).toContain("term.active_employee");
  });

  it("is read-only — write and commit routes are not mounted", async () => {
    const write = await post("/api/objects", { id: "term.x", type: "business_term" });
    const commit = await post("/api/git/commit", { message: "nope" });
    expect(write.status).toBe(404);
    expect(commit.status).toBe(404);
  });
});
