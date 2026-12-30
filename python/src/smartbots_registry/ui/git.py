from __future__ import annotations

import subprocess
from typing import Any, Dict, List, Optional


def _git(root: str, args: List[str]) -> str:
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True).stdout.strip()


def _try(root: str, args: List[str]) -> Optional[str]:
    try:
        return _git(root, args)
    except Exception:  # noqa: BLE001
        return None


def get_git_info(root: str) -> Dict[str, Any]:
    if _try(root, ["rev-parse", "--is-inside-work-tree"]) != "true":
        return {"isRepo": False, "branch": None, "changedFiles": [], "hasRemote": False}
    branch = _try(root, ["rev-parse", "--abbrev-ref", "HEAD"])
    try:
        status_raw = subprocess.run(["git", "status", "--porcelain"], cwd=root, check=True, capture_output=True, text=True).stdout
    except Exception:  # noqa: BLE001
        status_raw = ""
    changed = [l[3:].strip() for l in status_raw.split("\n") if len(l) > 3]
    changed = [c for c in changed if c]
    remotes = _try(root, ["remote"]) or ""
    return {"isRepo": True, "branch": branch, "changedFiles": changed, "hasRemote": len(remotes) > 0}


def commit_and_push(root: str, message: str, branch: Optional[str] = None, push: bool = False, paths: Optional[List[str]] = None) -> Dict[str, Any]:
    output: List[str] = []
    info = get_git_info(root)
    if not info["isRepo"]:
        return {"ok": False, "committed": False, "pushed": False, "branch": None, "message": "not a git repository", "output": output}
    if branch:
        output.append(_git(root, ["checkout", "-B", branch]))
    if paths:
        _git(root, ["add", "--", *paths])
    else:
        _git(root, ["add", "-A"])
    staged = _try(root, ["diff", "--cached", "--name-only"]) or ""
    if not staged:
        return {"ok": True, "committed": False, "pushed": False, "branch": get_git_info(root)["branch"], "message": "nothing to commit", "output": output}
    _git(root, ["commit", "-m", message])
    output.append(f"committed: {message}")
    cur = get_git_info(root)["branch"]
    pushed = False
    if push:
        if not info["hasRemote"]:
            output.append("skipped push: no git remote configured")
        else:
            _git(root, ["push", "-u", "origin", cur or "HEAD"])
            output.append(f"pushed to origin/{cur}")
            pushed = True
    return {"ok": True, "committed": True, "pushed": pushed, "branch": cur, "message": message, "output": output}


def list_branches(root: str) -> Dict[str, Any]:
    info = get_git_info(root)
    if not info["isRepo"]:
        return {"current": None, "branches": []}
    out = _try(root, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]) or ""
    return {"current": info["branch"], "branches": [s.strip() for s in out.split("\n") if s.strip()]}


def switch_branch(root: str, name: str, create: bool = False) -> Dict[str, Any]:
    info = get_git_info(root)
    if not info["isRepo"]:
        return {"ok": False, "branch": None, "message": "not a git repository"}
    if not create:
        pending = [f for f in info["changedFiles"] if f.startswith("domains/")]
        if pending:
            return {"ok": False, "branch": info["branch"], "message": "Commit or Propose your pending changes before switching attempts."}
    try:
        _git(root, ["checkout", "-b", name] if create else ["checkout", name])
    except subprocess.CalledProcessError as e:
        msg = (e.stderr or e.stdout or str(e)).strip().split("\n")[0]
        return {"ok": False, "branch": get_git_info(root)["branch"], "message": msg}
    return {"ok": True, "branch": get_git_info(root)["branch"]}
