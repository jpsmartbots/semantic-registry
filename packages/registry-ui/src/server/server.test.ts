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
    expect(data.objects.length).toBe(6);
    expect(data.problemCounts.errors).toBe(0);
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

  it("dry-run validate reports blast radius for a candidate edit", async () => {
    const { object } = await (await get("/api/objects/entity.employee")).json();
    const res = await (await post("/api/objects/validate", { ...object, version: "2.0.0" })).json();
    expect(res.ok).toBe(true);
    expect(res.affectedObjects).toContain("term.active_employee");
  });

  it("dry-run validate flags a bad candidate", async () => {
    const res = await (await post("/api/objects/validate", { id: "term.x", type: "business_term" })).json();
    expect(res.ok).toBe(false);
    expect(res.issues.length).toBeGreaterThan(0);
  });

  it("saves an object to disk and reloads", async () => {
    const { object } = await (await get("/api/objects/term.active_employee")).json();
    const edited = { ...object, synonyms: [...object.synonyms, "roster count"], version: "2.2.0" };
    const res = await (await post("/api/objects", edited)).json();
    expect(res.ok).toBe(true);
    const written = readFileSync(join(root, res.path), "utf8");
    expect(written).toContain("roster count");
    expect(written).toContain("version: 2.2.0");
  });

  it("rejects an invalid save with 400 + issues", async () => {
    const res = await post("/api/objects", { id: "bad id", type: "metric" });
    expect(res.status).toBe(400);
    expect((await res.json()).issues.length).toBeGreaterThan(0);
  });
});

describe("git commit endpoint", () => {
  it("commits staged changes in a real repo", async () => {
    const gitRoot = mkdtempSync(join(tmpdir(), "reg-git-"));
    cpSync(FIXTURE, gitRoot, { recursive: true });
    rmSync(join(gitRoot, ".smartbots"), { recursive: true, force: true });
    rmSync(join(gitRoot, "dist"), { recursive: true, force: true });
    execFileSync("git", ["init", "-q"], { cwd: gitRoot });
    execFileSync("git", ["config", "user.email", "t@t.dev"], { cwd: gitRoot });
    execFileSync("git", ["config", "user.name", "t"], { cwd: gitRoot });

    const app = createApp(gitRoot);
    const srv = app.listen(0);
    const b = `http://localhost:${(srv.address() as AddressInfo).port}`;
    const res = await (
      await fetch(b + "/api/git/commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "chore: seed", push: false }),
      })
    ).json();
    srv.close();

    expect(res.ok).toBe(true);
    expect(res.committed).toBe(true);
    const log = execFileSync("git", ["log", "--oneline"], { cwd: gitRoot, encoding: "utf8" });
    expect(log).toContain("chore: seed");
    expect(existsSync(gitRoot)).toBe(true);
  });
});
