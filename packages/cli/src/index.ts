#!/usr/bin/env node
import { Command } from "commander";
import { CliError, EXIT } from "./errors.js";
import { line, pc } from "./output.js";
import type { GlobalOpts } from "./output.js";
import { cmdInit } from "./commands/init.js";
import { cmdNew } from "./commands/new.js";
import { cmdLs } from "./commands/ls.js";
import { cmdShow } from "./commands/show.js";
import { cmdValidate } from "./commands/validate.js";
import { cmdTest } from "./commands/test.js";
import { cmdPlan } from "./commands/plan.js";
import { cmdPublish } from "./commands/publish.js";
import { cmdDoctor } from "./commands/doctor.js";
import { cmdUi } from "./commands/ui.js";
import { cmdServe } from "./commands/serve.js";
import type { ServeCmdOpts } from "./commands/serve.js";
import { cmdConnect } from "./commands/connect.js";
import { cmdImport } from "./commands/import.js";
import { cmdProfile } from "./commands/profile.js";
import { cmdDeploy } from "./commands/deploy.js";
import { cmdRenameDomain } from "./commands/rename-domain.js";

/** Wrap a command handler with uniform error handling + exit-code plumbing. */
function run(fn: () => number): void {
  try {
    process.exitCode = fn();
  } catch (err) {
    reportError(err);
  }
}

/** Async variant for commands that do I/O (ui, connect, import, deploy). */
async function runAsync(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    reportError(err);
  }
}

function reportError(err: unknown): void {
  if (err instanceof CliError) {
    line(pc.red(`error: ${err.message}`));
    process.exitCode = err.code;
  } else {
    line(pc.red(`error: ${(err as Error).message}`));
    process.exitCode = EXIT.config;
  }
}

const program = new Command();

program
  .name("registry")
  .description("Own, govern, and publish your enterprise semantic layer (SmartBots).")
  .version("0.1.0")
  .option("--json", "machine-readable JSON output")
  .option("--domain <name>", "scope to a single domain")
  .option("--target <platform>", "scope to a single adapter/platform")
  .option("--dry-run", "compute and show, but change nothing")
  .option("--verbose", "verbose logging")
  .option("--config <dir>", "registry root directory (default: auto-discover)");

program
  .command("init")
  .description("create a new registry (your org's governed meaning-layer repo)")
  .argument("<dir>", "directory to create, e.g. acme-registry")
  .option("--org <name>", "organization name (default: the directory name)")
  .option("--force", "scaffold into a non-empty directory")
  .action((dir: string, _o: unknown, cmd: Command) =>
    run(() => cmdInit(cmd.optsWithGlobals() as GlobalOpts & { org?: string; force?: boolean }, dir)),
  );

program
  .command("new")
  .description("scaffold a new context object")
  .argument("<type>", "object type or id prefix (term, metric, entity, rule, ...)")
  .argument("<name>", "snake_case name, e.g. active_employee")
  .action((type: string, name: string, _opts: unknown, cmd: Command) =>
    run(() => cmdNew(cmd.optsWithGlobals() as GlobalOpts, type, name)),
  );

program
  .command("ls")
  .description("list context objects")
  .option("--type <type>", "filter by object type")
  .action((_opts, cmd: Command) => run(() => cmdLs(cmd.optsWithGlobals() as GlobalOpts & { type?: string })));

program
  .command("show")
  .description("show one object with its references and dependents")
  .argument("<id>", "object id, e.g. term.active_employee")
  .action((id: string, _opts: unknown, cmd: Command) =>
    run(() => cmdShow(cmd.optsWithGlobals() as GlobalOpts, id)),
  );

program
  .command("validate")
  .description("validate schema, references, and version discipline")
  .action((_opts, cmd: Command) => run(() => cmdValidate(cmd.optsWithGlobals() as GlobalOpts)));

program
  .command("test")
  .description("run golden-question checks against published context")
  .action((_opts, cmd: Command) => run(() => cmdTest(cmd.optsWithGlobals() as GlobalOpts)));

program
  .command("plan")
  .description("diff the working tree against the published manifest (blast radius)")
  .action((_opts, cmd: Command) => run(() => cmdPlan(cmd.optsWithGlobals() as GlobalOpts)));

program
  .command("publish")
  .description("generate and write platform artifacts via adapters")
  .action((_opts, cmd: Command) => run(() => cmdPublish(cmd.optsWithGlobals() as GlobalOpts)));

program
  .command("doctor")
  .description("check configuration and registry health")
  .action((_opts, cmd: Command) => run(() => cmdDoctor(cmd.optsWithGlobals() as GlobalOpts)));

program
  .command("connect")
  .description("save a platform connection (databricks | neo4j) to adapters.config.yaml")
  .argument("<platform>", "platform to connect: databricks | neo4j")
  .option("--host <host>", "workspace/db host, e.g. dbc-xxxx.cloud.databricks.com")
  .option("--warehouse <id>", "Databricks SQL warehouse id")
  .option("--database <db>", "Neo4j database name (default neo4j)")
  .action((platform: string, _o: unknown, cmd: Command) =>
    runAsync(() => cmdConnect(cmd.optsWithGlobals() as GlobalOpts & { host?: string; warehouse?: string }, platform)),
  );

program
  .command("import")
  .description("import existing definitions from a platform as draft objects")
  .argument("<platform>", "source platform: databricks | neo4j")
  .option("--from <catalog.schema>", "Databricks Unity Catalog schema to import Metric Views from")
  .action((platform: string, _o: unknown, cmd: Command) =>
    runAsync(() => cmdImport(cmd.optsWithGlobals() as GlobalOpts & { from?: string }, platform)),
  );

program
  .command("profile")
  .description("scan a platform's tables/columns/values into a profile report (for capture)")
  .argument("<platform>", "source platform: databricks")
  .option("--from <catalog.schema>", "Unity Catalog scope to profile (optionally .table)")
  .option("--all", "profile value sets for all columns, not just low-cardinality dimensions")
  .option("--max-distinct <n>", "max distinct count to treat a column as a dimension (default 100)")
  .option("--top <n>", "how many top values to capture per dimension (default 25)")
  .action((platform: string, _o: unknown, cmd: Command) =>
    runAsync(() => cmdProfile(cmd.optsWithGlobals() as GlobalOpts & { from?: string; all?: boolean; maxDistinct?: string; top?: string }, platform)),
  );

program
  .command("deploy")
  .description("deploy to a live platform: --target databricks (Metric Views) | neo4j (graph schema)")
  .option("--into <catalog.schema>", "Databricks target schema for the Metric Views")
  .action((_o: unknown, cmd: Command) =>
    runAsync(() => cmdDeploy(cmd.optsWithGlobals() as GlobalOpts & { into?: string })),
  );

program
  .command("rename-domain")
  .description("rename a domain: move its objects and update the config")
  .argument("<old>", "current domain name")
  .argument("<new>", "new domain name")
  .action((oldD: string, newD: string, _o: unknown, cmd: Command) =>
    run(() => cmdRenameDomain(cmd.optsWithGlobals() as GlobalOpts, oldD, newD)),
  );

program
  .command("serve")
  .description("serve the registry to agents: semantic tools over MCP (--mcp) or REST")
  .option("--port <n>", "HTTP port for the REST transport", "7000")
  .option("--host <addr>", "interface to bind (default 127.0.0.1; 0.0.0.0 exposes it on the network)")
  .option("--token <secret>", "require `Authorization: Bearer <secret>` on REST calls (or set REGISTRY_TOKEN)")
  .option("--no-watch", "do not auto-reload when registry files change")
  .option("--mcp", "run as an MCP server on stdio (for `claude mcp add ... -- registry serve --mcp`)")
  .option("--query", "also mount the optional read-only SQL execution tool (off by default)")
  .option("--db <file>", "run the query tool against a local DuckDB file instead of Databricks (attached as catalog 'workspace')")
  .action((_o: unknown, cmd: Command) =>
    runAsync(() => cmdServe(cmd.optsWithGlobals() as ServeCmdOpts)),
  );

program
  .command("ui")
  .description("launch the git-backed authoring UI (browse + edit objects, ontology graph)")
  .option("--port <n>", "port to listen on", "4000")
  .option("--no-open", "do not open a browser window")
  .option("--read-only", "serve the viewer without editing (legacy read-only mode)")
  .action(async (_opts, cmd: Command) => {
    try {
      await cmdUi(cmd.optsWithGlobals() as GlobalOpts & { port?: string; open?: boolean; readOnly?: boolean });
    } catch (err) {
      if (err instanceof CliError) {
        line(pc.red(`error: ${err.message}`));
        process.exitCode = err.code;
      } else {
        line(pc.red(`error: ${(err as Error).message}`));
        process.exitCode = EXIT.config;
      }
    }
  });

program.addHelpText(
  "after",
  `
Create a registry:
  registry init acme-registry --domain hr      scaffold a new registry folder

Quick start (run inside a registry — a folder with registry.config.yaml):
  registry doctor                              check config + adapters
  registry new term active_employee --domain hr   scaffold an object (then edit its YAML)
  registry validate                            check schema, references, versions
  registry plan                                see what would change + blast radius
  registry publish                             generate platform artifacts into dist/
  registry ui                                  authoring UI: browse + edit objects, ontology graph

Knowledge graph:
  registry new entity supplier --domain supply_chain
  registry new relationship supplies --domain supply_chain   (edit the relation: block)

Agents (consumption):
  registry serve                               context engine for agents over REST (127.0.0.1:7000, auto-reloads)
  REGISTRY_TOKEN=… registry serve --host 0.0.0.0   expose on the network, bearer-token protected
  registry serve --mcp                         same tools as an MCP server on stdio
  registry serve --mcp --query                 + optional read-only SQL execution (meaning → number)
  claude mcp add semantic-registry -- registry serve --mcp   attach to Claude Code

Platforms:
  registry connect databricks --host <h> --warehouse <id>
  registry profile databricks --from <catalog.schema>        scan tables/columns/values → profiles/
  registry import databricks --from <catalog.schema>         import existing Metric Views
  registry deploy --target databricks --into <sandbox.schema> --dry-run

Full tutorial: https://github.com/jpsmartbots/semantic-registry#getting-started
`,
);

program.parse();
