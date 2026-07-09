import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { objectRelPath, slugFromName, stringifyObject } from "@smartbots/registry-core";
import type { ContextObject } from "@smartbots/registry-core";

/** Write a validated context object to its canonical file. Returns the relative path. */
export function writeObject(root: string, obj: ContextObject): string {
  const slug = slugFromName(obj.id);
  const relPath = objectRelPath(obj.domain, obj.type, slug);
  const abs = join(root, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, stringifyObject(obj));
  return relPath;
}
