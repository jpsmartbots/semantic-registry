import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { Express } from "express";
import { createRoutes } from "./routes.js";
import type { RouteOptions } from "./routes.js";

/** Locate the built web assets (packaged at dist/web, next to dist/server; or
 * dist/web beside the single-file bundle of @smartbots/registry). */
function resolveWebDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(here, "..", "web"), join(here, "..", "..", "dist", "web"), join(here, "web")];
  for (const c of candidates) {
    if (existsSync(join(c, "index.html"))) return c;
  }
  return null;
}

/** Build the Express app for a registry rooted at `root` (no listen — testable). */
export function createApp(root: string, opts: RouteOptions = {}): Express {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api", createRoutes(root, opts));

  const webDir = resolveWebDir();
  if (webDir) {
    app.use(express.static(webDir));
    // SPA fallback for non-API GET routes.
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(join(webDir, "index.html"));
    });
  }
  return app;
}
