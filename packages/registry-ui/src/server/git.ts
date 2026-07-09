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
  const status = trySilent(root, ["status", "--porcelain"]) ?? "";
  const changedFiles = status
    .split("\n")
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
  git(root, ["add", "-A"]);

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
