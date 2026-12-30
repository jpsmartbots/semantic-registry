import { defineConfig } from "tsup";

/**
 * One installable package: the CLI plus every @smartbots/* workspace package it
 * uses (core, serve, adapters, UI server) inlined into dist/index.js. Third-party
 * deps stay external and are installed from `dependencies`.
 */
export default defineConfig({
  // index = the `registry` CLI; lib = the programmatic API (Registry, ContextClient)
  entry: { index: "../cli/src/index.ts", lib: "src/lib.ts" },
  dts: { entry: { lib: "src/lib.ts" } },
  format: ["esm"],
  platform: "node",
  target: "node20",
  noExternal: [/^@smartbots\//],
  // native module, loaded lazily only for `serve --query --db`; optionalDependency
  external: ["@duckdb/node-api"],
  splitting: false,
  clean: true,
});
