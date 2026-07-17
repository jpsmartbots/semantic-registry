import { cpSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cmdValidate } from "./commands/validate.js";
import { cmdPlan } from "./commands/plan.js";
import { cmdPublish } from "./commands/publish.js";
import { cmdTest } from "./commands/test.js";
import { cmdLs } from "./commands/ls.js";
import { EXIT } from "./errors.js";
import type { GlobalOpts } from "./output.js";

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "../../../examples/org-hr");

let root: string;
let out: string;
let restore: () => void;

function capture(): void {
  out = "";
  const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
    out += String(chunk);
    return true;
  });
  restore = () => spy.mockRestore();
}

function json(): unknown {
  return JSON.parse(out);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reg-"));
  cpSync(FIXTURE, root, { recursive: true });
  // Drop any locally-generated publish output that may exist in the fixture dir.
  rmSync(join(root, ".smartbots"), { recursive: true, force: true });
  rmSync(join(root, "dist"), { recursive: true, force: true });
  capture();
});

afterEach(() => restore());

describe("CLI against the org-hr fixture", () => {
  const opts = (extra: Partial<GlobalOpts> = {}): GlobalOpts => ({ config: root, json: true, ...extra });

  it("validates cleanly", () => {
    const code = cmdValidate(opts());
    expect(code).toBe(EXIT.ok);
    expect((json() as { ok: boolean }).ok).toBe(true);
  });

  it("lists the fixture objects", () => {
    cmdLs(opts());
    expect((json() as unknown[]).length).toBe(10);
  });

  it("plans everything as new on a fresh registry", () => {
    cmdPlan(opts());
    const result = json() as { added: unknown[]; changed: unknown[] };
    expect(result.added.length).toBe(10);
    expect(result.changed.length).toBe(0);
  });

  it("publishes artifacts and then plans clean", () => {
    expect(cmdPublish(opts())).toBe(EXIT.ok);
    // second run: nothing to publish
    capture();
    cmdPlan(opts());
    const result = json() as { added: unknown[]; changed: unknown[]; removed: unknown[] };
    expect(result.added.length + result.changed.length + result.removed.length).toBe(0);
  });

  it("reports a breaking change with blast radius after a major bump", () => {
    cmdPublish(opts());
    const f = join(root, "domains/hr/entities/employee.yaml");
    writeFileSync(f, readFileSync(f, "utf8").replace("version: 1.0.0", "version: 2.0.0"));
    capture();
    cmdPlan(opts());
    const result = json() as {
      breakingCount: number;
      affectedObjects: string[];
      changed: { level: string }[];
    };
    expect(result.breakingCount).toBe(1);
    expect(result.changed[0]!.level).toBe("major");
    expect(result.affectedObjects).toContain("term.active_employee");
  });

  it("fails validation when a definition changes without a version bump", () => {
    cmdPublish(opts());
    const f = join(root, "domains/hr/terms/active_employee.yaml");
    writeFileSync(f, readFileSync(f, "utf8").replace("active as of the", "ACTIVE as of the"));
    capture();
    const code = cmdValidate(opts());
    expect(code).toBe(EXIT.content);
    expect(out).toContain("unbumped-change");
  });

  it("passes golden tests", () => {
    const code = cmdTest(opts());
    expect(code).toBe(EXIT.ok);
    expect((json() as { ok: boolean }).ok).toBe(true);
  });
});
