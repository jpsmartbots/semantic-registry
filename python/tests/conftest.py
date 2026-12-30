import os
import shutil
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURE = REPO_ROOT / "examples" / "org-hr"


@pytest.fixture
def fixture_root(tmp_path):
    """A fresh copy of examples/org-hr (without generated .smartbots/dist)."""
    root = tmp_path / "org-hr"
    shutil.copytree(FIXTURE, root)
    shutil.rmtree(root / ".smartbots", ignore_errors=True)
    shutil.rmtree(root / "dist", ignore_errors=True)
    return str(root)


def obj(**partial):
    """Test helper mirroring the TS `obj()` factory."""
    from smartbots_registry.schema import parse_context_object

    base = {
        "label": partial["id"],
        "definition": "d",
        "domain": "hr",
        "owner": "o",
        "version": "1.0.0",
        "effective_date": "2026-01-01",
    }
    base.update(partial)
    return parse_context_object(base)


def loaded(objects, domains=("hr",)):
    from smartbots_registry.config import parse_registry_config, AdaptersConfig
    from smartbots_registry.load import LoadedRegistry

    return LoadedRegistry(
        root="/tmp/reg",
        config=parse_registry_config({"org": "acme", "domains": list(domains)}),
        adapters=AdaptersConfig(),
        objects=list(objects),
        index={o.id: o for o in objects},
        files={o.id: f"domains/hr/{o.id}.yaml" for o in objects},
        problems=[],
    )
