import { z } from "zod";
import type { LoadedRegistry } from "./load.js";
import { OBJECT_STATUSES } from "./schema.js";
import type { ContextObject } from "./schema.js";

export const goldenCaseSchema = z.object({
  question: z.string().min(1),
  expects: z.object({
    object: z.string().min(1),
    contains: z.array(z.string()).default([]),
    status: z.enum(OBJECT_STATUSES).optional(),
  }),
});

export const goldenSuiteSchema = z.union([
  z.array(goldenCaseSchema),
  z.object({ cases: z.array(goldenCaseSchema) }),
]);

export type GoldenCase = z.infer<typeof goldenCaseSchema>;

export function parseGoldenSuite(raw: unknown): GoldenCase[] {
  const parsed = goldenSuiteSchema.parse(raw);
  return Array.isArray(parsed) ? parsed : parsed.cases;
}

export interface GoldenResult {
  question: string;
  object: string;
  passed: boolean;
  failures: string[];
}

export interface RunGoldenOptions {
  /**
   * Optional map of object id -> rendered/published text to assert against. When
   * omitted, assertions run against the object's own authored fields.
   */
  corpusById?: Map<string, string>;
}

function authoredText(obj: ContextObject): string {
  return [obj.label, obj.definition, ...obj.synonyms, ...obj.counter_examples, ...obj.examples]
    .join("\n")
    .toLowerCase();
}

/** Run golden cases deterministically (no LLM). */
export function runGolden(
  loaded: LoadedRegistry,
  cases: GoldenCase[],
  opts: RunGoldenOptions = {},
): GoldenResult[] {
  return cases.map((c) => {
    const failures: string[] = [];
    const obj = loaded.index.get(c.expects.object);
    if (!obj) {
      failures.push(`object '${c.expects.object}' not found in registry`);
      return { question: c.question, object: c.expects.object, passed: false, failures };
    }
    if (c.expects.status && obj.status !== c.expects.status) {
      failures.push(`status is '${obj.status}', expected '${c.expects.status}'`);
    }
    const text = (opts.corpusById?.get(obj.id) ?? authoredText(obj)).toLowerCase();
    for (const term of c.expects.contains) {
      if (!text.includes(term.toLowerCase())) {
        failures.push(`expected to contain "${term}"`);
      }
    }
    return { question: c.question, object: c.expects.object, passed: failures.length === 0, failures };
  });
}
