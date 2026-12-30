"""`registry` — the CLI (packages/cli/src/index.ts), built on typer.

Global options (--json, --domain, --target, --dry-run, --verbose, --config) are
accepted anywhere on the command line, as with the Node CLI."""
from __future__ import annotations

import sys
from typing import Callable, List, Optional

import click
import typer

from .errors import EXIT, CliError
from .output import GlobalOpts, line, pc

HELP_AFTER = """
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
  registry profile duckdb --db <file> --from <schema>        same, for a local DuckDB file
  registry import databricks --from <catalog.schema>         import existing Metric Views
  registry deploy --target databricks --into <sandbox.schema> --dry-run

Full tutorial: https://github.com/jpsmartbots/semantic-registry#getting-started
"""

app = typer.Typer(
    name="registry",
    help="Own, govern, and publish your enterprise semantic layer (SmartBots).",
    epilog=HELP_AFTER,
    add_completion=False,
    no_args_is_help=True,
    context_settings={"help_option_names": ["-h", "--help"]},
    rich_markup_mode=None,
    pretty_exceptions_enable=False,
)

_GLOBAL_FLAGS = {"--json", "--dry-run", "--verbose"}
_GLOBAL_VALUE = {"--domain", "--target", "--config"}


def _hoist_globals(argv: List[str]) -> List[str]:
    """Move global options that appear after the subcommand to the front (commander semantics)."""
    hoisted: List[str] = []
    rest: List[str] = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--":
            rest.extend(argv[i:])
            break
        if a in _GLOBAL_FLAGS:
            hoisted.append(a)
        elif a in _GLOBAL_VALUE and i + 1 < len(argv):
            hoisted += [a, argv[i + 1]]
            i += 1
        elif any(a.startswith(g + "=") for g in _GLOBAL_VALUE):
            hoisted.append(a)
        else:
            rest.append(a)
        i += 1
    return hoisted + rest


def _version(value: bool) -> None:
    if value:
        from .. import __version__

        typer.echo(__version__)
        raise typer.Exit()


@app.callback()
def _root(
    ctx: typer.Context,
    version: bool = typer.Option(False, "--version", "-V", help="output the version number", callback=_version, is_eager=True),
    json_: bool = typer.Option(False, "--json", help="machine-readable JSON output"),
    domain: Optional[str] = typer.Option(None, "--domain", metavar="<name>", help="scope to a single domain"),
    target: Optional[str] = typer.Option(None, "--target", metavar="<platform>", help="scope to a single adapter/platform"),
    dry_run: bool = typer.Option(False, "--dry-run", help="compute and show, but change nothing"),
    verbose: bool = typer.Option(False, "--verbose", help="verbose logging"),
    config: Optional[str] = typer.Option(None, "--config", metavar="<dir>", help="registry root directory (default: auto-discover)"),
) -> None:
    ctx.obj = GlobalOpts(json=json_, domain=domain, target=target, dry_run=dry_run, verbose=verbose, config=config)


def _report_error(err: BaseException) -> int:
    if isinstance(err, CliError):
        line(pc.red(f"error: {err.message}"))
        return err.code
    line(pc.red(f"error: {err}"))
    return EXIT.config


def _run(fn: Callable[[], Optional[int]]) -> None:
    """Uniform error handling + exit-code plumbing (index.ts `run`/`runAsync`)."""
    try:
        code = fn()
    except (CliError, Exception) as err:  # noqa: BLE001
        if isinstance(err, (click.exceptions.Exit, typer.Exit)):
            raise
        code = _report_error(err)
    if code:
        raise typer.Exit(code)


def _opts(ctx: typer.Context) -> GlobalOpts:
    return ctx.obj or GlobalOpts()


@app.command("init", help="create a new registry (your org's governed meaning-layer repo)")
def init_cmd(ctx: typer.Context, dir_: str = typer.Argument(..., metavar="<dir>", help="directory to create, e.g. acme-registry"),
             org: Optional[str] = typer.Option(None, "--org", metavar="<name>", help="organization name (default: the directory name)"),
             force: bool = typer.Option(False, "--force", help="scaffold into a non-empty directory")) -> None:
    from .commands.init import cmd_init

    _run(lambda: cmd_init(_opts(ctx), dir_, org=org, force=force))


@app.command("new", help="scaffold a new context object")
def new_cmd(ctx: typer.Context, type_: str = typer.Argument(..., metavar="<type>", help="object type or id prefix (term, metric, entity, rule, ...)"),
            name: str = typer.Argument(..., metavar="<name>", help="snake_case name, e.g. active_employee")) -> None:
    from .commands.new import cmd_new

    _run(lambda: cmd_new(_opts(ctx), type_, name))


@app.command("ls", help="list context objects")
def ls_cmd(ctx: typer.Context, type_: Optional[str] = typer.Option(None, "--type", metavar="<type>", help="filter by object type")) -> None:
    from .commands.ls import cmd_ls

    _run(lambda: cmd_ls(_opts(ctx), type_))


@app.command("show", help="show one object with its references and dependents")
def show_cmd(ctx: typer.Context, id_: str = typer.Argument(..., metavar="<id>", help="object id, e.g. term.active_employee")) -> None:
    from .commands.show import cmd_show

    _run(lambda: cmd_show(_opts(ctx), id_))


@app.command("validate", help="validate schema, references, and version discipline")
def validate_cmd(ctx: typer.Context) -> None:
    from .commands.validate import cmd_validate

    _run(lambda: cmd_validate(_opts(ctx)))


@app.command("test", help="run golden-question checks against published context")
def test_cmd(ctx: typer.Context) -> None:
    from .commands.test import cmd_test

    _run(lambda: cmd_test(_opts(ctx)))


@app.command("plan", help="diff the working tree against the published manifest (blast radius)")
def plan_cmd(ctx: typer.Context) -> None:
    from .commands.plan import cmd_plan

    _run(lambda: cmd_plan(_opts(ctx)))


@app.command("publish", help="generate and write platform artifacts via adapters")
def publish_cmd(ctx: typer.Context) -> None:
    from .commands.publish import cmd_publish

    _run(lambda: cmd_publish(_opts(ctx)))


@app.command("doctor", help="check configuration and registry health")
def doctor_cmd(ctx: typer.Context) -> None:
    from .commands.doctor import cmd_doctor

    _run(lambda: cmd_doctor(_opts(ctx)))


@app.command("connect", help="save a platform connection (databricks | neo4j) to adapters.config.yaml")
def connect_cmd(ctx: typer.Context, platform: str = typer.Argument(..., metavar="<platform>", help="platform to connect: databricks | neo4j"),
                host: Optional[str] = typer.Option(None, "--host", metavar="<host>", help="workspace/db host, e.g. dbc-xxxx.cloud.databricks.com"),
                warehouse: Optional[str] = typer.Option(None, "--warehouse", metavar="<id>", help="Databricks SQL warehouse id"),
                database: Optional[str] = typer.Option(None, "--database", metavar="<db>", help="Neo4j database name (default neo4j)")) -> None:
    from .commands.connect import cmd_connect

    _run(lambda: cmd_connect(_opts(ctx), platform, host=host, warehouse=warehouse, database=database))


@app.command("import", help="import existing definitions from a platform as draft objects")
def import_cmd(ctx: typer.Context, platform: str = typer.Argument(..., metavar="<platform>", help="source platform: databricks | neo4j"),
               from_: Optional[str] = typer.Option(None, "--from", metavar="<catalog.schema>", help="Databricks Unity Catalog schema to import Metric Views from")) -> None:
    from .commands.import_ import cmd_import

    _run(lambda: cmd_import(_opts(ctx), platform, from_=from_))


@app.command("profile", help="scan a platform's tables/columns/values into a profile report (for capture)")
def profile_cmd(ctx: typer.Context, platform: str = typer.Argument(..., metavar="<platform>", help="source platform: databricks | duckdb"),
                from_: Optional[str] = typer.Option(None, "--from", metavar="<catalog.schema>", help="scope to profile: <catalog.schema[.table]> (Databricks) or <schema[.table]> (DuckDB)"),
                db: Optional[str] = typer.Option(None, "--db", metavar="<file>", help="local DuckDB file to profile (with platform duckdb)"),
                all_: bool = typer.Option(False, "--all", help="profile value sets for all columns, not just low-cardinality dimensions"),
                max_distinct: Optional[str] = typer.Option(None, "--max-distinct", metavar="<n>", help="max distinct count to treat a column as a dimension (default 100)"),
                top: Optional[str] = typer.Option(None, "--top", metavar="<n>", help="how many top values to capture per dimension (default 25)")) -> None:
    from .commands.profile import cmd_profile

    _run(lambda: cmd_profile(_opts(ctx), platform, from_=from_, all_=all_, max_distinct=max_distinct, top=top, db=db))


@app.command("deploy", help="deploy to a live platform: --target databricks (Metric Views) | neo4j (graph schema)")
def deploy_cmd(ctx: typer.Context, into: Optional[str] = typer.Option(None, "--into", metavar="<catalog.schema>", help="Databricks target schema for the Metric Views")) -> None:
    from .commands.deploy import cmd_deploy

    _run(lambda: cmd_deploy(_opts(ctx), into=into))


@app.command("rename-domain", help="rename a domain: move its objects and update the config")
def rename_domain_cmd(ctx: typer.Context, old: str = typer.Argument(..., metavar="<old>", help="current domain name"),
                      new: str = typer.Argument(..., metavar="<new>", help="new domain name")) -> None:
    from .commands.rename_domain import cmd_rename_domain

    _run(lambda: cmd_rename_domain(_opts(ctx), old, new))


@app.command("serve", help="serve the registry to agents: semantic tools over MCP (--mcp) or REST")
def serve_cmd(ctx: typer.Context,
              port: int = typer.Option(7000, "--port", metavar="<n>", help="HTTP port for the REST transport"),
              host: Optional[str] = typer.Option(None, "--host", metavar="<addr>", help="interface to bind (default 127.0.0.1; 0.0.0.0 exposes it on the network)"),
              token: Optional[str] = typer.Option(None, "--token", metavar="<secret>", help="require `Authorization: Bearer <secret>` on REST calls (or set REGISTRY_TOKEN)"),
              watch: bool = typer.Option(True, "--watch/--no-watch", help="auto-reload when registry files change (--no-watch to disable)"),
              mcp: bool = typer.Option(False, "--mcp", help="run as an MCP server on stdio (for `claude mcp add ... -- registry serve --mcp`)"),
              query: bool = typer.Option(False, "--query", help="also mount the optional read-only SQL execution tool (off by default)"),
              db: Optional[str] = typer.Option(None, "--db", metavar="<file>", help="run the query tool against a local DuckDB file instead of Databricks (attached as catalog 'workspace')")) -> None:
    from .commands.serve import cmd_serve

    _run(lambda: (cmd_serve(_opts(ctx), port=port, host=host, token=token, watch=watch, mcp=mcp, query=query, db=db) and None))


@app.command("ui", help="launch the git-backed authoring UI (browse + edit objects, ontology graph)")
def ui_cmd(ctx: typer.Context,
           port: int = typer.Option(4000, "--port", metavar="<n>", help="port to listen on"),
           open_: bool = typer.Option(True, "--open/--no-open", help="open a browser window (--no-open to disable)"),
           read_only: bool = typer.Option(False, "--read-only", help="serve the viewer without editing (legacy read-only mode)")) -> None:
    from .commands.ui import cmd_ui

    _run(lambda: (cmd_ui(_opts(ctx), port=port, open_=open_, read_only=read_only) and None))


def main(argv: Optional[List[str]] = None) -> None:
    args = _hoist_globals(list(sys.argv[1:] if argv is None else argv))
    app(args=args, prog_name="registry")


if __name__ == "__main__":
    main()
