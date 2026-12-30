/** Minimal YAML emitter for previewing an object as it will be written to disk. */
const PLAIN = /^[A-Za-z_][A-Za-z0-9_ ./()&+-]*$/;
const RESERVED = /^(true|false|null|yes|no|on|off|~)$/i;

function scalar(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = String(v);
  if (s !== "" && PLAIN.test(s) && !RESERVED.test(s) && !s.endsWith(" ")) return s;
  return JSON.stringify(s);
}

function isEmpty(v: unknown): boolean {
  return (Array.isArray(v) && v.length === 0) || (isMap(v) && Object.keys(v).length === 0);
}
function isMap(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function emit(v: unknown, indent: number, out: string[]): void {
  const pad = "  ".repeat(indent);
  if (Array.isArray(v)) {
    for (const item of v) {
      if (isMap(item) && !isEmpty(item)) {
        const sub: string[] = [];
        emit(item, indent + 1, sub);
        out.push(`${pad}- ${sub[0]!.trimStart()}`, ...sub.slice(1));
      } else if (Array.isArray(item) && !isEmpty(item)) {
        out.push(`${pad}-`);
        emit(item, indent + 1, out);
      } else {
        out.push(`${pad}- ${isEmpty(item) ? (Array.isArray(item) ? "[]" : "{}") : scalar(item)}`);
      }
    }
    return;
  }
  if (isMap(v)) {
    for (const [k, val] of Object.entries(v)) {
      if (val === undefined) continue;
      if (isEmpty(val)) out.push(`${pad}${k}: ${Array.isArray(val) ? "[]" : "{}"}`);
      else if (Array.isArray(val)) { out.push(`${pad}${k}:`); emit(val, indent + 1, out); }
      else if (isMap(val)) { out.push(`${pad}${k}:`); emit(val, indent + 1, out); }
      else out.push(`${pad}${k}: ${scalar(val)}`);
    }
    return;
  }
  out.push(`${pad}${scalar(v)}`);
}

export function toYaml(value: unknown): string {
  const out: string[] = [];
  emit(value, 0, out);
  return out.join("\n");
}
