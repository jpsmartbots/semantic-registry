import { watch } from "node:fs";
import type { FSWatcher } from "node:fs";
import type { SnapshotHolder } from "./rest.js";

/** Paths that change without changing meaning (build output, audit logs, VCS). */
const IGNORED = /(^|[\\/])(node_modules|dist|\.smartbots|\.git)([\\/]|$)/;

export interface WatchHandle {
  close(): void;
}

/**
 * Hot-reload the snapshot when registry files change on disk, so agents see a
 * merged/pulled definition without anyone calling /api/reload. A rebuild that
 * fails (e.g. YAML saved mid-edit) keeps serving the last good snapshot.
 */
export function watchRegistry(
  holder: SnapshotHolder,
  log: (msg: string) => void = (m) => process.stderr.write(m + "\n"),
  debounceMs = 300,
): WatchHandle {
  let timer: NodeJS.Timeout | undefined;
  const watcher: FSWatcher = watch(holder.current.root, { recursive: true }, (_event, file) => {
    const name = file ? String(file) : "";
    if (name && (IGNORED.test(name) || !/\.(ya?ml|json)$/i.test(name))) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const before = holder.current.fingerprint;
      try {
        const snap = holder.reload();
        if (snap.fingerprint !== before) {
          log(`registry reloaded · ${snap.objects.length} objects · ${snap.fingerprint}`);
        }
      } catch (e) {
        log(`registry reload failed (still serving ${before}): ${(e as Error).message}`);
      }
    }, debounceMs);
  });
  watcher.on("error", (e) => log(`registry watch error: ${(e as Error).message}`));
  return {
    close() {
      clearTimeout(timer);
      watcher.close();
    },
  };
}
