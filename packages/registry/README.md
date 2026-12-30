# @smartbots/registry

Author and govern your organization's business meaning (terms, metrics, entities,
rules, value sets) as reviewed YAML, and serve it to AI agents as a **context
engine**: an in-memory, read-only service over REST and MCP.

This is a private package. Access is by invitation.

## Install

You will receive an access token. Set it once:

```bash
npm config set //registry.npmjs.org/:_authToken=<your-token>
```

Then:

```bash
npm install -g @smartbots/registry
```

## Create a registry

```bash
registry init acme-registry --domain hr
cd acme-registry
registry new term active_employee --domain hr   # then edit the YAML it creates
registry validate
```

`registry ui` opens a browser-based authoring UI on http://localhost:4000.

## Run the context engine

```bash
registry serve
```

Listens on `http://127.0.0.1:7000` and reloads automatically when registry files change.

Ask it for context from any agent or script:

```bash
curl -s localhost:7000/api/tools/define -H 'content-type: application/json' \
  -d '{"term":"active employee"}'
```

Tools: `bootstrap`, `define`, `resolve_value`, `neighborhood`, `metric`, `search`, `manifest`
(all `POST /api/tools/<name>`), plus `GET /healthz`.

**Claude Code / any MCP agent:**

```bash
claude mcp add semantic-registry -- registry serve --mcp
```

**Reach it from other machines:** it only listens locally by default. To expose it,
require a token:

```bash
REGISTRY_TOKEN=<long-random-secret> registry serve --host 0.0.0.0
# clients send:  Authorization: Bearer <long-random-secret>
```

## Use it from code

```js
import { Registry, ContextClient } from "@smartbots/registry";

// build time: create a registry and write governed objects (reviewable YAML)
const reg = Registry.init("./acme-registry", { org: "Acme", domain: "hr" });
reg.add({
  type: "business_term", name: "active_employee", domain: "hr",
  definition: "An employee on active payroll as of the reporting date.",
  synonyms: ["headcount"], counter_examples: ["Contractors"],
});
reg.upsert({ ... });          // overwrite by id
reg.validate();               // { ok, problems }
await reg.serve({ port: 7000, token: process.env.REGISTRY_TOKEN }); // in-process engine

// run time: look context up from a running server
const ctx = new ContextClient({ url: "http://127.0.0.1:7000", token: process.env.REGISTRY_TOKEN });
await ctx.define("headcount");
await ctx.resolveValue("employment type", "permanent");
await ctx.search("employee");
await ctx.neighborhood("employee", { depth: 2 });
```

Every response carries `registry_version`, the fingerprint of the snapshot that answered.

Run `registry --help` for every command.
