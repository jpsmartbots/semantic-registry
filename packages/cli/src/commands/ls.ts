import { loadContext } from "../context.js";
import { line, printJson, table } from "../output.js";
import type { GlobalOpts } from "../output.js";
import { EXIT } from "../errors.js";

export function cmdLs(opts: GlobalOpts & { type?: string }): number {
  const { loaded } = loadContext(opts);
  let objects = loaded.objects;
  if (opts.domain) objects = objects.filter((o) => o.domain === opts.domain);
  if (opts.type) objects = objects.filter((o) => o.type === opts.type);

  if (opts.json) {
    printJson(
      objects.map((o) => ({
        id: o.id,
        type: o.type,
        version: o.version,
        owner: o.owner,
        status: o.status,
        domain: o.domain,
      })),
    );
    return EXIT.ok;
  }

  if (objects.length === 0) {
    line("No context objects found.");
    return EXIT.ok;
  }
  line(
    table(
      ["ID", "TYPE", "VERSION", "STATUS", "OWNER"],
      objects.map((o) => [o.id, o.type, o.version, o.status, o.owner]),
    ),
  );
  return EXIT.ok;
}
