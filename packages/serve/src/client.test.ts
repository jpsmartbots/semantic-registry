import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { loadRegistry } from "@smartbots/registry-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ContextClient, ContextServerError } from "./client.js";
import { createHolder, createServeApp } from "./rest.js";
import { watchRegistry } from "./watch.js";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/org-hr");

let root: string;
let server: Server;
let url: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "reg-client-"));
  cpSync(FIXTURE, root, { recursive: true });
  const { app } = createServeApp(root, { token: "s3cret" });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server.close());

describe("bearer-token auth", () => {
  it("leaves /healthz open and rejects tool calls without the token", async () => {
    expect((await fetch(`${url}/healthz`)).status).toBe(200);
    const res = await fetch(`${url}/api/tools/define`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ term: "active employee" }),
    });
    expect(res.status).toBe(401);
  });

  it("rejects a wrong token with a typed client error", async () => {
    const bad = new ContextClient({ url, token: "nope" });
    await expect(bad.define("active employee")).rejects.toBeInstanceOf(ContextServerError);
    await expect(bad.define("active employee")).rejects.toMatchObject({ status: 401 });
  });
});

describe("ContextClient", () => {
  it("defines, resolves values, searches, and reports the serving fingerprint", async () => {
    const c = new ContextClient({ url, token: "s3cret" });
    const health = await c.health();
    expect(health.registry_version).toMatch(/^sha256:/);

    const def = await c.define("active fte");
    expect(def.registry_version).toBe(health.registry_version);
    expect((def.result as { found: boolean; object: { id: string } }).object.id).toBe("term.active_employee");

    const rv = await c.resolveValue("employment type", "permanent");
    expect(rv.result).toMatchObject({ resolved: true, canonical: "full_time", matched_via: "alias" });

    const s = await c.search("employee");
    expect((s.result as { results: unknown[] }).results.length).toBeGreaterThan(0);

    const scoped = await c.define("active fte", { domains: ["nonexistent"] });
    expect((scoped.result as { found: boolean }).found).toBe(false);
  });
});

describe("watchRegistry", () => {
  it("hot-swaps the snapshot when a YAML file changes and survives a broken edit", async () => {
    const holder = createHolder(root);
    const before = holder.current.fingerprint;
    const logs: string[] = [];
    const handle = watchRegistry(holder, (m) => logs.push(m), 50);
    try {
      const file = join(root, loadRegistry(root).files.get("term.active_employee")!);
      const original = readFileSync(file, "utf8");

      writeFileSync(file, original.replace(/^definition: .*$/m, "definition: Changed by the watcher test."));
      await waitFor(() => holder.current.fingerprint !== before);
      expect(holder.current.byId.get("term.active_employee")?.definition).toContain("Changed by the watcher test.");

      const good = holder.current.fingerprint;
      writeFileSync(file, "id: [not: valid yaml\n");
      await waitFor(() => logs.some((l) => l.includes("reload failed")));
      expect(holder.current.fingerprint).toBe(good); // last good snapshot still served

      writeFileSync(file, original);
      await waitFor(() => holder.current.fingerprint === before);
    } finally {
      handle.close();
    }
  });
});

async function waitFor(cond: () => boolean, ms = 4000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out waiting for condition");
}
