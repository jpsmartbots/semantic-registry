import { execFileSync } from "node:child_process";

export interface GitInfo {
  isRepo: boolean;
  branch: string | null;
  changedFiles: string[];
  hasRemote: boolean;
}

function git(root: string, args: string[]): string {
  // Capture stderr into the thrown error (don't inherit) so probe failures
  // like "not a git repository" stay quiet.
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function trySilent(root: string, args: string[]): string | null {
  try {
    return git(root, args);
  } catch {
    return null;
  }
}

export function getGitInfo(root: string): GitInfo {
  const inside = trySilent(root, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") {
    return { isRepo: false, branch: null, changedFiles: [], hasRemote: false };
  }
  const branch = trySilent(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  // Read porcelain WITHOUT the scalar `git()` trim: it would strip the leading
  // status-column space of ` M path`, throwing off the fixed `slice(3)` parse.
  let statusRaw = "";
  try {
    statusRaw = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch {
    statusRaw = "";
  }
  const changedFiles = statusRaw
    .split("\n")
    .filter((l) => l.length > 3)
    .map((l) => l.slice(3).trim())
    .filter(Boolean);
  const remotes = trySilent(root, ["remote"]) ?? "";
  return { isRepo: true, branch, changedFiles, hasRemote: remotes.length > 0 };
}

export interface CommitOptions {
  root: string;
  message: string;
  branch?: string;
  push?: boolean;
  /**
   * Repo-relative paths to stage. When provided, only these are `git add`-ed so a
   * governance commit never sweeps in unrelated dirty files. When omitted, falls
   * back to staging the whole tree (`git add -A`).
   */
  paths?: string[];
}

export interface CommitResult {
  ok: boolean;
  committed: boolean;
  pushed: boolean;
  branch: string | null;
  message?: string;
  output: string[];
}

/** Stage all changes, commit, and optionally push. Refuses outside a git repo. */
export function commitAndPush(opts: CommitOptions): CommitResult {
  const { root, message } = opts;
  const output: string[] = [];
  const info = getGitInfo(root);
  if (!info.isRepo) {
    return { ok: false, committed: false, pushed: false, branch: null, message: "not a git repository", output };
  }

  if (opts.branch) {
    output.push(git(root, ["checkout", "-B", opts.branch]));
  }
  if (opts.paths && opts.paths.length) {
    git(root, ["add", "--", ...opts.paths]);
  } else {
    git(root, ["add", "-A"]);
  }

  const staged = trySilent(root, ["diff", "--cached", "--name-only"]) ?? "";
  if (!staged) {
    return {
      ok: true,
      committed: false,
      pushed: false,
      branch: getGitInfo(root).branch,
      message: "nothing to commit",
      output,
    };
  }

  git(root, ["commit", "-m", message]);
  output.push(`committed: ${message}`);
  const branch = getGitInfo(root).branch;

  let pushed = false;
  if (opts.push) {
    if (!info.hasRemote) {
      output.push("skipped push: no git remote configured");
    } else {
      git(root, ["push", "-u", "origin", branch ?? "HEAD"]);
      output.push(`pushed to origin/${branch}`);
      pushed = true;
    }
  }

  return { ok: true, committed: true, pushed, branch, message, output };
}

/** List local branches ("attempts") plus the current one. */
export function listBranches(root: string): { current: string | null; branches: string[] } {
  const info = getGitInfo(root);
  if (!info.isRepo) return { current: null, branches: [] };
  const out = trySilent(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]) ?? "";
  const branches = out.split("\n").map((s) => s.trim()).filter(Boolean);
  return { current: info.branch, branches };
}

export interface SwitchResult {
  ok: boolean;
  branch: string | null;
  message?: string;
}

/**
 * Switch to (or create) a branch — an "attempt" at the context. Creating carries
 * the current working-tree drafts onto the new branch. Switching to an EXISTING
 * branch is refused while registry changes are pending, to avoid a confusing
 * carried-over state — Propose or discard first.
 */
export function switchBranch(opts: { root: string; name: string; create?: boolean }): SwitchResult {
  const { root, name, create } = opts;
  const info = getGitInfo(root);
  if (!info.isRepo) return { ok: false, branch: null, message: "not a git repository" };
  if (!create) {
    const pending = info.changedFiles.filter((f) => f.startsWith("domains/"));
    if (pending.length) {
      return { ok: false, branch: info.branch, message: "Commit or Propose your pending changes before switching attempts." };
    }
  }
  try {
    git(root, create ? ["checkout", "-b", name] : ["checkout", name]);
  } catch (e) {
    return { ok: false, branch: getGitInfo(root).branch, message: (e as Error).message.split("\n")[0] };
  }
  return { ok: true, branch: getGitInfo(root).branch };
}
