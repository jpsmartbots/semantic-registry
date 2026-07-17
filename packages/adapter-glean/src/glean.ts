import type { ContextObject } from "@smartbots/registry-core";

/** "Allowed values: a, b (aka …)" for an object with a controlled vocabulary. */
export function valuesLine(o: ContextObject): string | undefined {
  if (!o.values || !o.values.length) return undefined;
  return (
    "Allowed values: " +
    o.values.map((v) => (v.aliases?.length ? `${v.value} (aka ${v.aliases.join(", ")})` : v.value)).join(", ")
  );
}

/** Relationships whose subject is `id`, as readable strings. */
function relationshipsOf(id: string, rels: ContextObject[]): string[] {
  return rels
    .filter((r) => r.relation?.subject === id)
    .map((r) => `${r.label} → ${r.relation!.object} (${r.relation!.cardinality})`);
}

/** Human-readable governed glossary (markdown): one card per object. */
export function renderGlossary(domain: string, org: string, objects: ContextObject[]): string {
  const rels = objects.filter((o) => o.type === "relationship" && o.relation);
  const sorted = [...objects].sort((a, b) => a.id.localeCompare(b.id));
  const lines: string[] = [
    `# ${org} — ${domain} glossary`,
    "",
    "> Governed definitions from the semantic registry. Do not edit by hand.",
    "",
  ];
  for (const o of sorted) {
    lines.push(`## ${o.label}`);
    lines.push(`_${o.type}${o.kind ? ` · ${o.kind}` : ""} · owner: ${o.owner || "unassigned"} · ${o.status}_`);
    lines.push("");
    lines.push(o.definition);
    const vl = valuesLine(o);
    if (vl) lines.push("", vl);
    if (o.synonyms.length) lines.push("", `Also known as: ${o.synonyms.join(", ")}`);
    if (o.counter_examples.length) {
      lines.push("", "Not:");
      for (const c of o.counter_examples) lines.push(`- ${c}`);
    }
    const rl = relationshipsOf(o.id, rels);
    if (rl.length) lines.push("", `Relationships: ${rl.join("; ")}`);
    lines.push("");
  }
  return lines.join("\n");
}

interface GleanCustomProp {
  name: string;
  value: string;
}
interface GleanDocument {
  id: string;
  title: string;
  objectType: string;
  body: { mimeType: string; textContent: string };
  permissions: { allowAnonymousAccess: boolean };
  customProperties: GleanCustomProp[];
}
export interface GleanPayload {
  datasource: string;
  documents: GleanDocument[];
}

function bodyText(o: ContextObject, rels: ContextObject[]): string {
  const parts = [o.definition];
  const vl = valuesLine(o);
  if (vl) parts.push(vl + ".");
  if (o.synonyms.length) parts.push(`Also known as: ${o.synonyms.join(", ")}.`);
  if (o.counter_examples.length) parts.push(`Excludes: ${o.counter_examples.join("; ")}.`);
  const rl = relationshipsOf(o.id, rels);
  if (rl.length) parts.push(`Relationships: ${rl.join("; ")}.`);
  return parts.join(" ");
}

/**
 * A Glean Indexing-API-shaped payload — one document per governed object, so search
 * and Glean Assistant ground answers in the owned definitions. `customProperties`
 * carry the governance metadata (type/kind/owner/domain/synonyms). Exact API field
 * names are confirmed on push; kept here so that's a one-file change.
 */
export function gleanDocuments(domain: string, objects: ContextObject[]): GleanPayload {
  const rels = objects.filter((o) => o.type === "relationship" && o.relation);
  const documents: GleanDocument[] = [...objects]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((o) => ({
      id: o.id,
      title: o.label,
      objectType: o.type,
      body: { mimeType: "text/plain", textContent: bodyText(o, rels) },
      permissions: { allowAnonymousAccess: true },
      customProperties: [
        { name: "type", value: o.type },
        ...(o.kind ? [{ name: "kind", value: o.kind }] : []),
        { name: "owner", value: o.owner || "unassigned" },
        { name: "domain", value: o.domain },
        { name: "status", value: o.status },
        ...(o.synonyms.length ? [{ name: "synonyms", value: o.synonyms.join(", ") }] : []),
      ],
    }));
  return { datasource: `semantic_registry_${domain}`, documents };
}
