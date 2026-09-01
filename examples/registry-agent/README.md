# registry-agent — a standalone governed agent (Anthropic SDK)

Proof that **any agent** can consume a semantic registry — no Claude app
required. A single-file agent on the official `@anthropic-ai/sdk` tool runner:
it spawns `registry serve --query` for the registry at `REGISTRY_DIR`, exposes
the serve tools (bootstrap/define/resolve_value/neighborhood/metric/search/query)
to Claude over the REST transport, and enforces the governed discipline in its
system prompt (meaning before data, SQL only from bindings, draft flags, audit
citations).

```bash
npm install
export ANTHROPIC_API_KEY=...            # the agent's brain
export DATABRICKS_TOKEN=...             # only needed for the SQL query tool

REGISTRY_DIR=~/my-registry node agent.mjs check          # plumbing test, no key needed
REGISTRY_DIR=~/my-registry node agent.mjs ask "what does X mean and what is its current value?"
REGISTRY_DIR=~/my-registry node agent.mjs report out.md  # the registry's agent_contract IS the report spec
```

`report` looks up the registry's `agent_contract` object and uses its governed
definition as the report specification — the registry, not the code, decides
what the report contains and what language it may use.
