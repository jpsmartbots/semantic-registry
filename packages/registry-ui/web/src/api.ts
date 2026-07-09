import type {
  CommitResult,
  ContextObject,
  RegistrySnapshot,
  Schema,
  ValidateResult,
} from "./types";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok && res.status >= 500) throw new Error(`request failed: ${res.status}`);
  return (await res.json()) as T;
}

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
  async validate(candidate: ContextObject): Promise<ValidateResult> {
    return json(
      await fetch("/api/objects/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(candidate),
      }),
    );
  },
  async save(
    obj: ContextObject,
  ): Promise<{ ok: boolean; path?: string; issues?: { path: (string | number)[]; message: string }[] }> {
    return json(
      await fetch("/api/objects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(obj),
      }),
    );
  },
  async commit(message: string, push: boolean, branch?: string): Promise<CommitResult> {
    return json(
      await fetch("/api/git/commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, push, branch }),
      }),
    );
  },
};
