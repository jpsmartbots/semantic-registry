import { resolveRoot } from "../context.js";
import { CliError, EXIT } from "../errors.js";
import { line, pc } from "../output.js";
import type { GlobalOpts } from "../output.js";

interface UiModule {
  startServer(opts: { root: string; port?: number; open?: boolean }): Promise<{ url: string }>;
}

/** Launch the git-backed authoring UI over the current registry. */
export async function cmdUi(opts: GlobalOpts & { port?: string; open?: boolean }): Promise<void> {
  const root = resolveRoot(opts);
  let mod: UiModule;
  try {
    mod = (await import("@smartbots/registry-ui")) as unknown as UiModule;
  } catch {
    throw new CliError(
      "The authoring UI is not installed. Add @smartbots/registry-ui to your project.",
      EXIT.config,
    );
  }
  const port = opts.port ? Number(opts.port) : 4000;
  const { url } = await mod.startServer({ root, port, open: opts.open !== false });
  line(`${pc.green("registry ui")} → ${pc.bold(url)}   ${pc.dim(`(serving ${root})`)}`);
  line(pc.dim("Read-only viewer. Author on the terminal (`registry …`). Press Ctrl+C to stop."));
}
