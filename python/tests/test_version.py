"""Port of packages/core/src/version.test.ts"""
from smartbots_registry.version import classify_version_change, compare_semver, is_breaking, parse_semver


def test_parses_valid_versions():
    assert parse_semver("2.1.3") == {"major": 2, "minor": 1, "patch": 3}


def test_rejects_invalid_versions():
    assert parse_semver("2.1") is None
    assert parse_semver("v2.1.3") is None


def test_compares_versions():
    assert compare_semver("1.0.0", "2.0.0") < 0
    assert compare_semver("2.1.0", "2.0.9") > 0
    assert compare_semver("1.2.3", "1.2.3") == 0


def test_classify():
    assert classify_version_change(None, "1.0.0") == "new"
    assert classify_version_change("1.0.0", None) == "removed"
    assert classify_version_change("1.0.0", "2.0.0") == "major"
    assert classify_version_change("1.0.0", "1.1.0") == "minor"
    assert classify_version_change("1.0.0", "1.0.1") == "patch"
    assert classify_version_change("1.0.0", "1.0.0") == "none"


def test_breaking():
    assert is_breaking("major")
    assert is_breaking("removed")
    assert not is_breaking("minor")
