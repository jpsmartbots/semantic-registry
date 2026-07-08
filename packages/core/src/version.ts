import { SEMVER_RE } from "./schema.js";

export interface Semver {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(v: string): Semver | null {
  const m = SEMVER_RE.exec(v);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

/** -1 if a<b, 0 if equal, 1 if a>b. Invalid versions sort last. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return pa ? -1 : pb ? 1 : 0;
  return (
    pa.major - pb.major || pa.minor - pb.minor || pa.patch - pb.patch
  );
}

export type ChangeLevel = "new" | "patch" | "minor" | "major" | "removed" | "none";

/**
 * Classify a version transition. A major bump is a breaking change (gated by
 * governance); minor/patch propagate automatically.
 */
export function classifyVersionChange(oldV: string | null, newV: string | null): ChangeLevel {
  if (oldV === null && newV !== null) return "new";
  if (oldV !== null && newV === null) return "removed";
  if (oldV === null || newV === null) return "none";
  const a = parseSemver(oldV);
  const b = parseSemver(newV);
  if (!a || !b) return "none";
  if (b.major !== a.major) return "major";
  if (b.minor !== a.minor) return "minor";
  if (b.patch !== a.patch) return "patch";
  return "none";
}

export function isBreaking(level: ChangeLevel): boolean {
  return level === "major" || level === "removed";
}
