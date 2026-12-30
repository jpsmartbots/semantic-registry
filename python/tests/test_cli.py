"""Port of packages/cli/src/cli.test.ts, plus the typer entry point."""
import json
import os
import re

import pytest
from typer.testing import CliRunner

from smartbots_registry.cli import _hoist_globals, app
from smartbots_registry.cli.commands.ls import cmd_ls
from smartbots_registry.cli.commands.plan import cmd_plan
from smartbots_registry.cli.commands.publish import cmd_publish
from smartbots_registry.cli.commands.test import cmd_test
from smartbots_registry.cli.commands.validate import cmd_validate
from smartbots_registry.cli.errors import EXIT
from smartbots_registry.cli.output import GlobalOpts


def opts(root, **extra):
    return GlobalOpts(config=root, json=True, **extra)


def out_json(capsys):
    return json.loads(capsys.readouterr().out)


def test_validates_cleanly(fixture_root, capsys):
    assert cmd_validate(opts(fixture_root)) == EXIT.ok
    assert out_json(capsys)["ok"] is True


def test_lists_objects(fixture_root, capsys):
    cmd_ls(opts(fixture_root))
    assert len(out_json(capsys)) == 10


def test_plans_everything_new(fixture_root, capsys):
    cmd_plan(opts(fixture_root))
    r = out_json(capsys)
    assert len(r["added"]) == 10 and len(r["changed"]) == 0


def test_publish_then_plan_clean(fixture_root, capsys):
    assert cmd_publish(opts(fixture_root)) == EXIT.ok
    published = out_json(capsys)
    files = [f for t in published["targets"] for f in t["files"]]
    assert "dist/claude/hr.context.md" in files and "dist/databricks/hr/metric_views/workforce.yaml" in files
    assert "dist/neo4j/schema.cypher" in files and "dist/glean/hr.glean.json" in files
    assert os.path.exists(os.path.join(fixture_root, ".smartbots", "published.json"))
    cmd_plan(opts(fixture_root))
    r = out_json(capsys)
    assert len(r["added"]) + len(r["changed"]) + len(r["removed"]) == 0


def test_breaking_change_blast_radius(fixture_root, capsys):
    cmd_publish(opts(fixture_root))
    capsys.readouterr()
    f = os.path.join(fixture_root, "domains/hr/entities/employee.yaml")
    text = open(f).read()
    open(f, "w").write(text.replace("version: 1.0.0", "version: 2.0.0"))
    cmd_plan(opts(fixture_root))
    r = out_json(capsys)
    assert r["breakingCount"] == 1
    assert r["changed"][0]["level"] == "major"
    assert "term.active_employee" in r["affectedObjects"]


def test_unbumped_change_fails_validation(fixture_root, capsys):
    cmd_publish(opts(fixture_root))
    capsys.readouterr()
    f = os.path.join(fixture_root, "domains/hr/terms/active_employee.yaml")
    text = open(f).read()
    open(f, "w").write(text.replace("active as of the", "ACTIVE as of the"))
    assert cmd_validate(opts(fixture_root)) == EXIT.content
    assert "unbumped-change" in capsys.readouterr().out


def test_golden_tests_pass(fixture_root, capsys):
    assert cmd_test(opts(fixture_root)) == EXIT.ok
    assert out_json(capsys)["ok"] is True


# ---------------- typer entry point ----------------
runner = CliRunner()


def invoke(args):
    """Like `main()`: global options may follow the subcommand."""
    return runner.invoke(app, _hoist_globals(list(args)))


def test_hoists_global_options():
    assert _hoist_globals(["new", "term", "x", "--domain", "hr", "--json"]) == ["--domain", "hr", "--json", "new", "term", "x"]
    assert _hoist_globals(["serve", "--port", "1", "--config=/r"]) == ["--config=/r", "serve", "--port", "1"]


def test_cli_init_new_validate_show(tmp_path):
    target = tmp_path / "demo"
    r = invoke(["init", str(target), "--domain", "hr", "--json"])
    assert r.exit_code == 0, r.output
    created = json.loads(r.output)
    assert created["domains"] == ["hr"] and created["files"] > 5
    assert (target / ".gitignore").exists() and not (target / "_gitignore").exists()
    assert "org: demo" in (target / "registry.config.yaml").read_text()

    r = invoke(["new", "term", "active_employee", "--domain", "hr", "--config", str(target), "--json"])
    assert r.exit_code == 0, r.output
    assert json.loads(r.output) == {"created": "domains/hr/terms/active_employee.yaml", "id": "term.active_employee", "type": "business_term"}

    r = invoke(["--config", str(target), "--json", "ls"])
    assert [o["id"] for o in json.loads(r.output)] == ["term.active_employee"]

    r = invoke(["--config", str(target), "--json", "validate"])
    assert r.exit_code == 0 and json.loads(r.output)["ok"] is True  # draft w/o owner is only a warning

    r = invoke(["--config", str(target), "show", "term.active_employee"])
    assert r.exit_code == 0 and "Active Employee" in r.output

    r = invoke(["--config", str(target), "doctor"])
    assert r.exit_code == 0 and "enabled: claude, databricks" in r.output

    r = invoke(["--config", str(target), "--json", "rename-domain", "hr", "people"])
    assert r.exit_code == 0 and json.loads(r.output)["count"] == 1
    assert (target / "domains/people/terms/active_employee.yaml").exists()

    r = invoke(["--config", str(target), "connect", "databricks", "--host", "h", "--warehouse", "w"])
    assert r.exit_code == 0 and "saved" in r.output
    assert "warehouse_id: w" in (target / "adapters.config.yaml").read_text()


def test_cli_errors_and_exit_codes(tmp_path, fixture_root):
    r = invoke(["--config", str(tmp_path), "validate"])
    assert r.exit_code == EXIT.config and "No registry.config.yaml" in r.output
    r = invoke(["--config", fixture_root, "new", "nope", "x", "--domain", "hr"])
    assert r.exit_code == EXIT.config and "Unknown type" in r.output
    r = invoke(["--config", fixture_root, "show", "term.missing"])
    assert r.exit_code == EXIT.config
    r = invoke(["--config", fixture_root, "deploy", "--into", "sb.demo", "--dry-run"])
    assert r.exit_code == 0 and "CREATE OR REPLACE VIEW `sb`.`demo`.`workforce`" in r.output
    r = invoke(["--config", fixture_root, "deploy", "--target", "neo4j", "--dry-run"])
    assert r.exit_code == 0 and "constraint_employee_id" in r.output
    r = invoke(["--config", fixture_root, "deploy", "--target", "databricks", "--into", "sb.demo"])
    assert r.exit_code == EXIT.config and "not configured" in r.output
    r = invoke(["--version"])
    assert r.exit_code == 0 and r.output.strip() == "0.1.0"
    r = invoke(["--help"])
    assert "registry serve --mcp" in r.output


def test_cli_serve_prints_lines(fixture_root):
    from smartbots_registry.cli.commands.serve import cmd_serve

    started = cmd_serve(GlobalOpts(config=fixture_root), port=0, host="0.0.0.0", watch=False, block=False)
    try:
        assert started.url.startswith("http://localhost:")
    finally:
        started.stop()
