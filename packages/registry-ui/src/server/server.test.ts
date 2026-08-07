import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../../../examples/org-hr");

function freshRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "reg-ui-"));
  cpSync(FIXTURE, root, { recursive: true });
  rmSync(join(root, ".smartbots"), { recursive: true, force: true });
  rmSync(join(root, "dist"), { recursive: true, force: true });
  return root;
}

async function startApp(root: string, opts?: { readOnly?: boolean }) {
  const app = createApp(root, opts);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const req = (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { server, base, req, close: () => server.close() };
}

// ---- read (GET) API ----
describe("registry-ui server (read API)", () => {
  let root: string;
  let ctx: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => {
    root = freshRoot();
    ctx = await startApp(root);
  });
  afterAll(() => ctx.close());

  it("serves the registry snapshot", async () => {
    const data = await (await ctx.req("GET", "/api/registry")).json();
    expect(data.config.org).toBe("Acme Corp");
    expect(data.objects.length).toBe(10);
    expect(data.problemCounts.errors).toBe(0);
    expect(data.readOnly).toBe(false);
  });

  it("serves the ontology graph (entity nodes + relationship edges)", async () => {
    const g = await (await ctx.req("GET", "/api/graph")).json();
    expect(g.nodes.map((n: { id: string }) => n.id)).toContain("entity.department");
    const reportsTo = g.edges.find((e: { id: string }) => e.id === "rel.reports_to");
    expect(reportsTo.subject).toBe("entity.employee");
    expect(reportsTo.object).toBe("entity.employee");
    expect(reportsTo.cardinality).toBe("many_to_one");
  });

  it("serves schema metadata", async () => {
    const data = await (await ctx.req("GET", "/api/schema")).json();
    expect(data.types).toContain("business_term");
    expect(data.idPrefixes.business_term).toBe("term");
    expect(data.platformSuggestions).toContain("claude");
  });

  it("returns an object with references and dependents", async () => {
    const data = await (await ctx.req("GET", "/api/objects/entity.employee")).json();
    expect(data.object.label).toBe("Employee");
    expect(data.referencedBy).toContain("term.active_employee");
  });
});

// ---- write API (default editable) ----
describe("registry-ui server (write API)", () => {
  let root: string;
  let ctx: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => {
    root = freshRoot();
    ctx = await startApp(root);
  });
  afterAll(() => ctx.close());

  it("PUT updates an object and reserializes its YAML", async () => {
    const { object } = await (await ctx.req("GET", "/api/objects/term.active_employee")).json();
    object.definition = "An edited definition from the authoring UI.";
    const res = await ctx.req("PUT", "/api/objects/term.active_employee", object);
    expect(res.status).toBe(200);
    const yaml = readFileSync(join(root, "domains/hr/terms/active_employee.yaml"), "utf8");
    expect(yaml).toContain("An edited definition from the authoring UI.");
  });

  it("PUT rejects a body whose id does not match the path", async () => {
    const res = await ctx.req("PUT", "/api/objects/term.active_employee", { id: "term.other" });
    expect(res.status).toBe(400);
  });

  it("POST creates a new draft object", async () => {
    const obj = {
      id: "term.ui_created", type: "business_term", label: "UI Created", definition: "made in the UI",
      domain: "hr", owner: "", version: "0.1.0", effective_date: "2026-01-01", status: "draft",
    };
    const res = await ctx.req("POST", "/api/objects", obj);
    expect(res.status).toBe(201);
    expect((await res.json()).file).toBe("domains/hr/terms/ui_created.yaml");
  });

  it("POST returns 422 with problems for an invalid object", async () => {
    const res = await ctx.req("POST", "/api/objects", { id: "term.bad", type: "business_term" });
    expect(res.status).toBe(422);
    expect((await res.json()).problems.length).toBeGreaterThan(0);
  });

  it("bulk patch applies a field to many objects", async () => {
    const res = await ctx.req("POST", "/api/objects/bulk", { ids: ["term.active_employee"], patch: { owner: "QA Bot" } });
    const body = await res.json();
    expect(body.results[0].ok).toBe(true);
    expect(readFileSync(join(root, "domains/hr/terms/active_employee.yaml"), "utf8")).toContain("QA Bot");
  });

  it("DELETE removes an object file", async () => {
    const res = await ctx.req("DELETE", "/api/objects/term.ui_created");
    expect(res.status).toBe(200);
    const missing = await ctx.req("GET", "/api/objects/term.ui_created");
    expect(missing.status).toBe(404);
  });
});

// ---- read-only mode still refuses writes ----
describe("registry-ui server (read-only mode)", () => {
  let ctx: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => {
    ctx = await startApp(freshRoot(), { readOnly: true });
  });
  afterAll(() => ctx.close());

  it("does not mount write routes", async () => {
    expect((await ctx.req("PUT", "/api/objects/term.active_employee", { id: "term.active_employee" })).status).toBe(404);
    expect((await ctx.req("POST", "/api/objects", { id: "term.x" })).status).toBe(404);
    expect((await ctx.req("POST", "/api/git/propose", { message: "x", branch: "edit/x" })).status).toBe(404);
  });
});

// ---- governance: propose commits a scoped branch, never main ----
describe("registry-ui server (propose / git)", () => {
  let root: string;
  let ctx: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => {
    root = freshRoot();
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    git("init");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("add", "-A");
    git("commit", "-m", "initial");
    git("branch", "-M", "main");
    ctx = await startApp(root);
  });
  afterAll(() => ctx.close());

  it("commits only registry changes to a feature branch, refusing main", async () => {
    // Edit an object (a domains/** change) and drop an unrelated dirty file.
    const { object } = await (await ctx.req("GET", "/api/objects/term.active_employee")).json();
    object.definition = "Proposed edit.";
    await ctx.req("PUT", "/api/objects/term.active_employee", object);
    writeFileSync(join(root, "UNRELATED.txt"), "should not be committed");

    const changes = await (await ctx.req("GET", "/api/changes")).json();
    expect(changes.changes).toContain("domains/hr/terms/active_employee.yaml");

    // Refuses a protected branch.
    const bad = await ctx.req("POST", "/api/git/propose", { message: "x", branch: "main" });
    expect(bad.status).toBe(400);

    // Commits to a feature branch, scoped to the registry file only.
    const ok = await ctx.req("POST", "/api/git/propose", { message: "propose edit", branch: "edit/test", push: false });
    expect(ok.status).toBe(200);
    const result = await ok.json();
    expect(result.committed).toBe(true);
    expect(result.branch).toBe("edit/test");

    const files = execFileSync("git", ["show", "--name-only", "--pretty=format:", "HEAD"], { cwd: root, encoding: "utf8" });
    expect(files).toContain("domains/hr/terms/active_employee.yaml");
    expect(files).not.toContain("UNRELATED.txt");
  });
});

// ---- attempts (branches) ----
describe("registry-ui server (attempts / branches)", () => {
  let root: string;
  let ctx: Awaited<ReturnType<typeof startApp>>;
  beforeAll(async () => {
    root = freshRoot();
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    git("init");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("add", "-A");
    git("commit", "-m", "initial");
    git("branch", "-M", "main");
    ctx = await startApp(root);
  });
  afterAll(() => ctx.close());

  it("lists, creates, and switches attempts; refuses bad switches", async () => {
    const start = await (await ctx.req("GET", "/api/branches")).json();
    expect(start.current).toBe("main");
    expect(start.branches).toContain("main");

    const create = await ctx.req("POST", "/api/git/switch", { name: "attempt/alt-model", create: true });
    expect(create.status).toBe(200);
    expect((await create.json()).branch).toBe("attempt/alt-model");

    const listed = await (await ctx.req("GET", "/api/branches")).json();
    expect(listed.current).toBe("attempt/alt-model");
    expect(listed.branches).toEqual(expect.arrayContaining(["main", "attempt/alt-model"]));

    const back = await ctx.req("POST", "/api/git/switch", { name: "main", create: false });
    expect(back.status).toBe(200);
    expect((await back.json()).branch).toBe("main");

    expect((await ctx.req("POST", "/api/git/switch", { name: "does-not-exist", create: false })).status).toBe(400);
    expect((await ctx.req("POST", "/api/git/switch", { name: "main", create: true })).status).toBe(400);
  });
});
