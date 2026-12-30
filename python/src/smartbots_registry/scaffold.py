"""`registry init`: create a registry folder from the bundled template."""
from __future__ import annotations

import os
import re
from typing import Dict, List, Optional, TypedDict

RENAMED_DOTFILES: Dict[str, str] = {"_gitignore": ".gitignore"}
DOMAIN_RE = re.compile(r"^[a-z0-9_]+$")


class ScaffoldResult(TypedDict):
    root: str
    org: str
    package: str
    domains: List[str]
    files: int


def resolve_template_dir() -> str:
    """Packaged next to this module (smartbots_registry/template), or the repo template in dev."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "template"),
        os.path.join(here, "..", "..", "..", "templates", "default"),
    ]
    for c in candidates:
        if os.path.exists(os.path.join(c, "registry.config.yaml")):
            return os.path.normpath(c)
    raise RuntimeError("Could not locate the registry template directory.")


def _to_pkg_name(name: str) -> str:
    s = re.sub(r"[^a-z0-9-]+", "-", name.lower())
    s = re.sub(r"^-+|-+$", "", s)
    return s or "semantic-registry"


def _copy_tree(src: str, dest: str, org: str, pkg_name: str) -> int:
    count = 0
    os.makedirs(dest, exist_ok=True)
    for entry in sorted(os.listdir(src)):
        frm = os.path.join(src, entry)
        to = os.path.join(dest, RENAMED_DOTFILES.get(entry, entry))
        if os.path.isdir(frm):
            count += _copy_tree(frm, to, org, pkg_name)
        else:
            with open(frm, "rb") as fh:
                raw = fh.read()
            try:
                content = raw.decode("utf-8").replace("__ORG__", org).replace("__PKG_NAME__", pkg_name).encode("utf-8")
            except UnicodeDecodeError:
                content = raw
            with open(to, "wb") as fh:
                fh.write(content)
            count += 1
    return count


def scaffold_registry(dir_: str, org: Optional[str] = None, domain: Optional[str] = None, force: bool = False, cwd: Optional[str] = None) -> ScaffoldResult:
    """Create a new registry folder from the bundled template. Raises on a bad target."""
    root = os.path.abspath(os.path.join(cwd or os.getcwd(), dir_))
    org = org or os.path.basename(root)
    pkg_name = _to_pkg_name(os.path.basename(root))

    if os.path.exists(root) and os.listdir(root) and not force:
        raise ValueError(f"{root} is not empty (use force to scaffold into it anyway)")
    if domain and not DOMAIN_RE.match(domain):
        raise ValueError(f"invalid domain '{domain}' (use lowercase letters, digits, underscores)")

    files = _copy_tree(resolve_template_dir(), root, org, pkg_name)
    if domain:
        cfg = os.path.join(root, "registry.config.yaml")
        with open(cfg, "r", encoding="utf-8") as fh:
            text = fh.read()
        text = re.sub(r"^domains:.*$", f"domains: [{domain}]", text, count=1, flags=re.M)
        with open(cfg, "w", encoding="utf-8") as fh:
            fh.write(text)
    return {"root": root, "org": org, "package": pkg_name, "domains": [domain] if domain else [], "files": files}
