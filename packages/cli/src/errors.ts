/** Exit codes shared across the CLI (documented in the plan). */
export const EXIT = {
  ok: 0,
  content: 1, // validation / test failures
  config: 2, // missing or invalid configuration
  connectivity: 3, // reserved for live-platform adapters
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** An error that carries an intended process exit code. */
export class CliError extends Error {
  readonly code: ExitCode;
  constructor(message: string, code: ExitCode = EXIT.config) {
    super(message);
    this.name = "CliError";
    this.code = code;
  }
}
