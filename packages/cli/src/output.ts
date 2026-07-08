import pc from "picocolors";

export interface GlobalOpts {
  json?: boolean;
  domain?: string;
  target?: string;
  dryRun?: boolean;
  verbose?: boolean;
  config?: string;
}

export function printJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

export function line(text = ""): void {
  process.stdout.write(text + "\n");
}

export function severityColor(severity: "error" | "warning"): (s: string) => string {
  return severity === "error" ? pc.red : pc.yellow;
}

/** Render a simple left-aligned column table. */
export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const fmt = (cells: string[]) =>
    cells.map((c, i) => (c ?? "").padEnd(widths[i]!)).join("  ").trimEnd();
  const out = [pc.bold(fmt(headers)), fmt(widths.map((w) => "-".repeat(w)))];
  for (const r of rows) out.push(fmt(r));
  return out.join("\n");
}

export { pc };
