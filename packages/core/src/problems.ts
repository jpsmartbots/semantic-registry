export type Severity = "error" | "warning";

export interface Problem {
  severity: Severity;
  /** Machine-readable code, e.g. `schema`, `duplicate-id`, `orphaned-ref`. */
  code: string;
  message: string;
  /** Object id the problem relates to, when applicable. */
  objectId?: string;
  /** File path the problem relates to, when applicable. */
  file?: string;
}

export function hasErrors(problems: Problem[]): boolean {
  return problems.some((p) => p.severity === "error");
}

export function countBySeverity(problems: Problem[]): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const p of problems) {
    if (p.severity === "error") errors++;
    else warnings++;
  }
  return { errors, warnings };
}
