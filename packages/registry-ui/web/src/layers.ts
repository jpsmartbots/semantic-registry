export const LAYERS = ["temporal", "factual", "process", "authority", "decision", "risk"] as const;

/** KG-layer colors (approx. the reference palette). */
export const LAYER_COLORS: Record<string, string> = {
  temporal: "#7f77dd",
  factual: "#378add",
  process: "#1d9e75",
  authority: "#639922",
  decision: "#ba7517",
  risk: "#e24b4a",
};

const FALLBACK = "#888780";

export function colorForKind(kind?: string): string {
  return (kind && LAYER_COLORS[kind]) || FALLBACK;
}

/** Distinct kinds present in a set of objects, standard layers first. */
export function kindsPresent(kinds: (string | undefined)[]): string[] {
  const set = new Set(kinds.filter(Boolean) as string[]);
  const ordered = LAYERS.filter((l) => set.has(l));
  const extra = [...set].filter((k) => !(LAYERS as readonly string[]).includes(k)).sort();
  return [...ordered, ...extra];
}
