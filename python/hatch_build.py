"""Hatch build hook: bundle the non-Python assets the wheel needs.

  ../templates/default              -> src/smartbots_registry/template   (scaffold for `registry init`)
  ../packages/registry-ui/dist/web  -> src/smartbots_registry/ui_static  (prebuilt authoring UI)

Mirrors packages/registry/scripts/copy-assets.mjs. `.gitignore` ships as
`_gitignore` (as the npm bundle does) and `registry init` restores the name.
"""
from __future__ import annotations

import shutil
from pathlib import Path

from hatchling.builders.hooks.plugin.interface import BuildHookInterface


class CopyAssetsHook(BuildHookInterface):
    PLUGIN_NAME = "custom"

    def initialize(self, version, build_data):  # noqa: ANN001
        here = Path(self.root)
        repo = here.parent
        pkg = here / "src" / "smartbots_registry"

        template_src = repo / "templates" / "default"
        template_dst = pkg / "template"
        if template_src.is_dir():
            shutil.rmtree(template_dst, ignore_errors=True)
            shutil.copytree(template_src, template_dst)
            gi = template_dst / ".gitignore"
            if gi.exists():
                gi.rename(template_dst / "_gitignore")

        web_src = repo / "packages" / "registry-ui" / "dist" / "web"
        web_dst = pkg / "ui_static"
        if (web_src / "index.html").exists():
            shutil.rmtree(web_dst, ignore_errors=True)
            shutil.copytree(web_src, web_dst)
