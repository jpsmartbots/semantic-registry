import { useState } from "react";
import { api } from "./api";
import { Icon } from "./ui";
import type { CommitResult } from "./types";

const PROTECTED = ["main", "master"];

export function ProposeDialog(props: {
  branch: string | null;
  hasRemote: boolean;
  changes: string[];
  onClose: () => void;
  onProposed: () => void;
}) {
  const suggested = props.branch && !PROTECTED.includes(props.branch) ? props.branch : "edit/registry-updates";
  const [branch, setBranch] = useState(suggested);
  const [message, setMessage] = useState("Update registry semantics via authoring UI");
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<(CommitResult & { error?: string }) | null>(null);

  const onProtected = PROTECTED.includes(branch.trim());
  const nothing = props.changes.length === 0;

  async function propose() {
    setBusy(true);
    const res = await api.propose(message, branch.trim(), push);
    setBusy(false);
    setResult(res.body);
    if (res.ok && res.body.committed) setTimeout(props.onProposed, 1200);
  }

  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <span className="typebox" style={{ "--c": "#2272B4" } as React.CSSProperties}><Icon.branch size={18} /></span>
          <div><h2>Propose changes</h2><div className="muted small">Commit your edits to a branch for review.</div></div>
          <span className="spacer" />
          <button className="iconbtn" title="Close" onClick={props.onClose}><Icon.close size={14} /></button>
        </div>
        {nothing ? (
          <div className="emptyline">No pending registry changes. Edit an object and save it first.</div>
        ) : (
          <>
            <div className="mlabel">{props.changes.length} changed file{props.changes.length === 1 ? "" : "s"}</div>
            <ul className="changelist">{props.changes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
            <label className="mfield">Branch
              <input value={branch} onChange={(e) => setBranch(e.target.value)} />
            </label>
            {onProtected && <div className="problem error">Refusing to commit onto a protected branch — pick a feature branch (e.g. edit/…).</div>}
            <label className="mfield">Commit message
              <input value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
            <label className="check">
              <input type="checkbox" checked={push} disabled={!props.hasRemote} onChange={(e) => setPush(e.target.checked)} />
              {props.hasRemote ? " push branch to origin (then open a PR)" : " push (no git remote configured)"}
            </label>
          </>
        )}
        {result && (
          <div className={`problem ${result.ok && result.committed ? "success" : "error"}`}>
            {result.error ?? (result.committed ? `Committed to ${result.branch}${result.pushed ? " · pushed" : ""}. Open a PR to merge.` : result.message ?? "nothing committed")}
          </div>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={props.onClose}>Close</button>
          <button className="btn primary" disabled={busy || nothing || onProtected || !branch.trim() || !message.trim()} onClick={propose}>
            {busy ? "Committing…" : "Commit to branch"}
          </button>
        </div>
      </div>
    </div>
  );
}
