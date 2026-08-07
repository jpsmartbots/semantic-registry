import type {
  BranchesResult,
  ChangesResult,
  CommitResult,
  ContextObject,
  GraphData,
  Problem,
  RegistrySnapshot,
  SaveResult,
  Schema,
} from "./types";

async function json<T>(res: Response): Promise<T> {
  if (!res.ok && res.status >= 500) throw new Error(`request failed: ${res.status}`);
  return (await res.json()) as T;
}

/** Response wrapper carrying the HTTP status so callers can branch on 422/409. */
export interface ApiResponse<T> {
  status: number;
  ok: boolean;
  body: T;
}

async function send<T>(method: string, url: string, body?: unknown): Promise<ApiResponse<T>> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const parsed = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, ok: res.ok, body: parsed };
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
  async graph(): Promise<GraphData> {
    return json(await fetch("/api/graph"));
  },
  async changes(): Promise<ChangesResult> {
    return json(await fetch("/api/changes"));
  },
  async branches(): Promise<BranchesResult> {
    return json(await fetch("/api/branches"));
  },

  // ---- writes (only mounted when the server is not read-only) ----
  updateObject(id: string, obj: ContextObject): Promise<ApiResponse<SaveResult & { problems: Problem[] }>> {
    return send("PUT", `/api/objects/${encodeURIComponent(id)}`, obj);
  },
  createObject(obj: ContextObject): Promise<ApiResponse<SaveResult & { problems: Problem[] }>> {
    return send("POST", "/api/objects", obj);
  },
  deleteObject(id: string): Promise<ApiResponse<{ ok: boolean; file: string }>> {
    return send("DELETE", `/api/objects/${encodeURIComponent(id)}`);
  },
  bulkPatch(ids: string[], patch: Record<string, unknown>): Promise<ApiResponse<{ results: { id: string; ok: boolean; problems?: Problem[] }[] }>> {
    return send("POST", "/api/objects/bulk", { ids, patch });
  },
  propose(message: string, branch: string, push: boolean): Promise<ApiResponse<CommitResult & { error?: string }>> {
    return send("POST", "/api/git/propose", { message, branch, push });
  },
  switchBranch(name: string, create: boolean): Promise<ApiResponse<{ ok: boolean; branch: string | null; message?: string; error?: string }>> {
    return send("POST", "/api/git/switch", { name, create });
  },
};
