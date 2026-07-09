# __ORG__ — Semantic Context Registry

This repository is **__ORG__'s owned meaning layer**: the governed, versioned
definitions of business terms, metrics, entities, and rules that every AI
platform (Databricks/Genie, Claude, Glean, BI) consumes. Semantics are authored
here once and published to each platform via adapters — never inferred per
platform.

## Quickstart

```bash
pnpm install
registry doctor            # check config + adapters
registry ui                # author in a browser (business stewards) — http://localhost:4000
# or author from the CLI:
registry new term active_employee --domain hr
# edit the generated file, then:
registry validate
registry plan              # see what would change and its blast radius
registry publish           # generate platform artifacts
registry test              # golden-question checks
```

## How it works

- **Author** definitions as YAML under `domains/<domain>/`. Each is typed,
  versioned (semver), owned, and carries counter-examples (what's *excluded*).
- **Govern** with git: `CODEOWNERS` routes each domain to its steward; a major
  version bump is a breaking change gated by review; `registry plan` shows the
  downstream blast radius before merge.
- **Publish** with `registry publish` — adapters compile your objects into
  Databricks Metric Views + Genie instructions, Claude context blocks + MCP
  specs, etc.

Do not edit generated artifacts on the platforms — edit here and re-publish.
