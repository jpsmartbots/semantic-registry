"""Exit codes shared across the CLI (errors.ts)."""
from __future__ import annotations


class EXIT:
    ok = 0
    content = 1  # validation / test failures
    config = 2  # missing or invalid configuration
    connectivity = 3  # live-platform adapters


class CliError(Exception):
    """An error that carries an intended process exit code."""

    def __init__(self, message: str, code: int = EXIT.config):
        super().__init__(message)
        self.message = message
        self.code = code
