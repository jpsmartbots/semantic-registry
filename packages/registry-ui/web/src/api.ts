import type { ContextObject, GraphData, RegistrySnapshot, Schema } from "./types";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok && res.status >= 500) throw new Error(`request failed: ${res.status}`);
  return (await res.json()) as T;
}

/** Read-only API — the UI never mutates; all changes happen on the terminal. */
export const api = {
  async schema(): Promise<Schema> {
    return json(await fetch("/api/schema"));
  },
  async registry(): Promise<RegistrySnapshot> {
    return json(await fetch("/api/registry"));
  },
  async object(id: string): Promise<{
    object: ContextObject;
    references: string[];
    referencedBy: string[];
    file: string;
  }> {
    return json(await fetch(`/api/objects/${encodeURIComponent(id)}`));
  },
  async graph(): Promise<GraphData> {
    return json(await fetch("/api/graph"));
  },
};
