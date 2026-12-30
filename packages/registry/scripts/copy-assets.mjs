// Copy the non-code assets the bundle needs next to it:
//   ../registry-ui/dist/web   -> dist/web   (authoring UI static files)
//   ../../templates/default   -> template   (scaffold for `registry init`)
// npm drops `.gitignore` from tarballs, so it ships as `_gitignore`; init restores it.
import { cpSync, existsSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = join(pkg, "..", "registry-ui", "dist", "web");
const template = join(pkg, "..", "..", "templates", "default");

if (!existsSync(join(web, "index.html"))) {
  console.error(`missing ${web} — build @smartbots/registry-ui first (pnpm build at the repo root)`);
  process.exit(1);
}
cpSync(web, join(pkg, "dist", "web"), { recursive: true });

rmSync(join(pkg, "template"), { recursive: true, force: true });
cpSync(template, join(pkg, "template"), { recursive: true });
renameSync(join(pkg, "template", ".gitignore"), join(pkg, "template", "_gitignore"));
console.log("copied web assets → dist/web, template → template/");
