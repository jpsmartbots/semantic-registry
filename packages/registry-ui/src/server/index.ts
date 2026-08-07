import { execFile } from "node:child_process";
import type { Server } from "node:http";
import { createApp } from "./app.js";

export { createApp } from "./app.js";

export interface StartOptions {
  root: string;
  port?: number;
  open?: boolean;
  readOnly?: boolean;
}

export interface StartedServer {
  server: Server;
  url: string;
  port: number;
}

function openBrowser(url: string): void {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  execFile(cmd, [url], () => {});
}

/** Start the authoring server for a registry root. Resolves once listening. */
export function startServer(opts: StartOptions): Promise<StartedServer> {
  const port = opts.port ?? 4000;
  const app = createApp(opts.root, { readOnly: opts.readOnly });
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      const url = `http://localhost:${port}`;
      if (opts.open) openBrowser(url);
      resolve({ server, url, port });
    });
  });
}
