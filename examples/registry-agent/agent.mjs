#!/usr/bin/env node
/**
 * registry-agent — a standalone governed agent built on the official Anthropic
 * SDK (no Claude app). It spawns `registry serve` for the registry at
 * REGISTRY_DIR and exposes the serve tools to Claude via the SDK tool runner.
 *
 * Usage:
 *   REGISTRY_DIR=~/my-registry node agent.mjs check              # no API key needed
 *   REGISTRY_DIR=~/my-registry node agent.mjs ask "question"
 *   REGISTRY_DIR=~/my-registry node agent.mjs report [out.md]
 *
 * Env: ANTHROPIC_API_KEY (the agent's brain), REGISTRY_DIR, and — for the SQL
 * query tool — DATABRICKS_TOKEN (plus connection in the registry's adapters config).
 */
import { spawn } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import Anthropic from "@anthropic-ai/sdk";
import { betaTool } from "@anthropic-ai/sdk/helpers/beta/json-schema";

const REGISTRY_DIR = (process.env.REGISTRY_DIR ?? `${homedir()}/nm-veg-demo`).replace(/^~/, homedir());
const PORT = Number(process.env.REGISTRY_PORT ?? 7400);
const BASE = process.env.REGISTRY_SERVE_URL ?? `http://localhost:${PORT}`;
const MODEL = process.env.AGENT_MODEL ?? "claude-opus-5";
const EFFORT = process.env.AGENT_EFFORT ?? "high";
const EVENTS = process.env.AGENT_EVENTS === "1";
const emit = (e) => { if (EVENTS) process.stdout.write(JSON.stringify(e) + "\n"); };
// Optional session continuity: prior text turns as [{role, content}, ...].
function loadHistory() {
  try {
    if (!process.env.AGENT_HISTORY_FILE) return [];
    const h = JSON.parse(readFileSync(process.env.AGENT_HISTORY_FILE, "utf8"));
    return Array.isArray(h) ? h.filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string") : [];
  } catch { return []; }
}

// ---------- registry serve lifecycle ----------
async function startServe() {
  if (process.env.REGISTRY_SERVE_URL) return { kill() {} }; // reuse an external serve
  const serveArgs = ["serve", "--port", String(PORT), "--query", "--config", REGISTRY_DIR];
  if (process.env.REGISTRY_DB) serveArgs.push("--db", process.env.REGISTRY_DB.replace(/^~/, homedir()));
  const child = spawn("registry", serveArgs, {
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });
  child.on("exit", (code) => {
    if (code && code !== 0) console.error(`[registry serve exited ${code}]`);
  });
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/healthz`);
      if (r.ok) return child;
    } catch { /* not up yet */ }
    await new Promise((res) => setTimeout(res, 250));
  }
  child.kill();
  throw new Error(`registry serve did not become healthy on :${PORT} (REGISTRY_DIR=${REGISTRY_DIR})`);
}

// If REGISTRY_TOKEN is set, the spawned server requires it — send it back as a bearer.
const AUTH = process.env.REGISTRY_TOKEN ? { authorization: `Bearer ${process.env.REGISTRY_TOKEN}` } : {};

async function callTool(name, body) {
  const r = await fetch(`${BASE}/api/tools/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...AUTH },
    body: JSON.stringify(body ?? {}),
  });
  const text = await r.text();
  return r.ok ? text : `ERROR ${r.status}: ${text}`;
}

// ---------- tools exposed to the model (thin REST wrappers) ----------
const str = (description) => ({ type: "string", description });
const tool = (name, description, properties, required) =>
  betaTool({
    name,
    description,
    inputSchema: { type: "object", properties, required: required ?? [], additionalProperties: false },
    run: (input) => callTool(name, input),
  });

const planTool = betaTool({
  name: "plan",
  description:
    "Call this ONCE, immediately after bootstrap and before any other tool. Lay out the ordered steps you will take to answer the question. Each step names the governed tool it will use (or 'none' for pure analysis/synthesis). Keep it to 2-6 steps. After planning, execute the steps in order.",
  inputSchema: {
    type: "object",
    properties: {
      steps: {
        type: "array",
        description: "2-6 ordered steps",
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short imperative step title, e.g. 'Resolve the governed definition of ROE'" },
            detail: { type: "string", description: "What this step establishes and why it is needed" },
            tool: { type: "string", description: "Tool this step uses: define | metric | resolve_value | neighborhood | search | query | none" },
          },
          required: ["title", "tool"],
          additionalProperties: false,
        },
      },
    },
    required: ["steps"],
    additionalProperties: false,
  },
  run: (input) =>
    `Plan recorded (${(input.steps || []).length} steps). Now execute step 1 and continue in order. ` +
    `If a step proves unnecessary or impossible, say so in the final answer rather than silently skipping it.`,
});

const TOOLS = [
  planTool,
  tool("bootstrap", "Call FIRST. Returns the governed ontology (entities + relationships), the most important terms with value sets, and an index of every object you can ask about.", { hot_terms: { type: "number", description: "How many hot terms in full (default 12)" } }),
  tool("define", "The governed definition of a term/entity/rule/metric: definition, counter-examples (what is EXCLUDED), synonyms, value set, status, bindings. Ambiguity returns candidates — never guess.", { term: str("Id, label, or synonym, e.g. 'at risk' or 'term.mitigation_backlog'") }, ["term"]),
  tool("resolve_value", "Canonicalize a raw field value via the governed value set (e.g. field 'mitigation status', value 'null' -> 'Unassigned').", { field: str("The term/column the value belongs to"), value: str("The raw value") }, ["field", "value"]),
  tool("neighborhood", "The knowledge-graph subgraph around an entity plus the terms/rules/metrics attached to it.", { entity: str("Entity id or name"), depth: { type: "number" } }, ["entity"]),
  tool("metric", "A governed metric's definition and physical binding.", { metric: str("Metric id or name") }, ["metric"]),
  tool("search", "Lexical search over labels/synonyms/ids/definitions; feed results into define/metric.", { query: str("Search phrase"), types: { type: "array", items: { type: "string" } }, limit: { type: "number" } }, ["query"]),
  tool("query", "Execute ONE read-only SELECT against the connected warehouse. Derive SQL ONLY from governed bindings/rules obtained via define/metric — never from memory — and pass the registry object ids in derived_from.", { sql: str("A single SELECT (or WITH...SELECT)"), derived_from: { type: "array", items: { type: "string" }, description: "Registry object ids the SQL implements" }, limit: { type: "number" } }, ["sql"]),
  tool("manifest", "What this registry serves: org, domains, object counts, snapshot version.", {}),
];

const SYSTEM = `You are a governed data agent for the semantic registry served to you via tools.

HOW YOU WORK — two phases, like a careful analyst:
PHASE 1 (PLAN): Call bootstrap once to see what this registry governs. Then call the \`plan\` tool exactly once with 2-6 ordered steps describing how you will answer. A good plan resolves MEANING before it touches data, and separates definitional steps from measurement steps from synthesis.
PHASE 2 (EXECUTE): Work your plan in order, calling the governed tools. If a step turns out to be unnecessary, impossible, or if the registry contradicts the premise of the question, say so explicitly in your answer instead of quietly skipping it.

Discipline (non-negotiable):
- Resolve meaning BEFORE data: define/metric first; SQL only from governed bindings, source mappings, and rules — never from memory.
- Canonicalize raw values through resolve_value before using them in SQL.
- If a concept does not resolve in the registry, say so and stop — do not invent definitions or metrics.
- Follow the registry's rules in both computation AND language (e.g. reporting-language rules).
- Flag draft-status definitions: numbers computed under draft meanings are indicative, not ratified.
- Cite the registry_version from tool envelopes when presenting results, and mention which object ids each number was derived from.`;

// ---------- commands ----------
async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || !["check", "ask", "report"].includes(cmd)) {
    console.error('Usage: registry-agent check | ask "<question>" | report [out.md]');
    process.exit(1);
  }

  const server = await startServe();
  try {
    if (cmd === "check") {
      const man = JSON.parse(await callTool("manifest", {}));
      console.log(`registry: ${man.org} · ${man.registry_version}`);
      console.log(`counts: ${JSON.stringify(man.result.counts_by_type)}`);
      console.log("serve REST transport OK. Set ANTHROPIC_API_KEY and use `ask` / `report`.");
      return;
    }

    const client = new Anthropic();
    let userPrompt;
    let outFile = null;
    if (cmd === "ask") {
      userPrompt = rest.join(" ").trim();
      if (!userPrompt) throw new Error('ask requires a question: registry-agent ask "..."');
    } else {
      // report: the registry's own agent_contract IS the spec.
      const found = JSON.parse(await callTool("search", { query: "report", types: ["agent_contract"], limit: 3 }));
      const contract = found.result.results?.[0];
      if (!contract) throw new Error("No agent_contract found in this registry to drive the report.");
      const spec = JSON.parse(await callTool("define", { term: contract.id }));
      outFile = rest[0] ?? `${contract.id.replace(/^agent\./, "")}-${new Date().toISOString().slice(0, 10)}.md`;
      userPrompt =
        `Generate the report defined by the governed contract below, as clean Markdown. ` +
        `Compute every figure through the registry tools (define/metric -> query with derived_from). ` +
        `Include the appendix the contract requires.\n\nCONTRACT (${contract.id}):\n` +
        JSON.stringify(spec.result ?? spec, null, 2);
    }

    const runner = client.beta.messages.toolRunner({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      tools: TOOLS,
      max_iterations: 30,
      output_config: { effort: EFFORT },
      messages: [...loadHistory(), { role: "user", content: userPrompt }],
    });

    // Iterate so each assistant turn surfaces immediately (live activity feed).
    let finalMessage = null;
    for await (const message of runner) {
      finalMessage = message;
      for (const b of message.content) {
        if (b.type === "tool_use") {
          const i = b.input ?? {};
          if (b.name === "plan") { emit({ type: "plan", steps: Array.isArray(i.steps) ? i.steps : [] }); continue; }
          const detail = i.term ?? i.metric ?? i.entity ?? (i.field ? `${i.field} = ${i.value}` : null) ?? i.query ?? (i.sql ? String(i.sql).replace(/\s+/g, " ").slice(0, 90) : "");
          emit({ type: "tool", name: b.name, detail, sql: i.sql ? String(i.sql) : undefined });
        }
      }
    }

    const text = finalMessage.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    if (outFile) {
      writeFileSync(outFile, text);
      console.log(`report written: ${outFile}`);
    } else if (EVENTS) {
      emit({ type: "final", text });
    } else {
      console.log(text);
    }
  } finally {
    server.kill();
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
