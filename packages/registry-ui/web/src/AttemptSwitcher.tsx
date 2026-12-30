import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { Icon } from "./ui";

/**
 * Switch between "attempts" (git branches) or start a new one. An attempt is an
 * isolated, reviewable line of context work; Propose commits it, PR review merges
 * the winner. Creating carries current drafts onto the new branch.
 */
export function AttemptSwitcher(props: { current: string | null; editable: boolean; onSwitched: () => void }) {
  const [open, setOpen] = useState(false);
  const [branches, setBranches] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api.branches().then((b) => setBranches(b.branches)).catch(() => setBranches([]));
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  async function go(name: string, create: boolean) {
    setBusy(true);
    const res = await api.switchBranch(name, create);
    setBusy(false);
    setOpen(false);
    if (!res.ok) { alert(res.body.message ?? res.body.error ?? "switch failed"); return; }
    props.onSwitched();
  }

  function newAttempt() {
    const name = window.prompt("Name this attempt (a new branch):", "attempt/");
    if (name && name.trim()) go(name.trim(), true);
  }

  const label = props.current ?? "no repo";
  if (!props.editable) return <div className="attempt-static" title="Current attempt (branch)"><Icon.branch size={14} /> {label}</div>;

  return (
    <div className="attempts" ref={ref}>
      <button className="attemptbtn" disabled={busy || !props.current} onClick={() => setOpen((o) => !o)} title="Switch or start an attempt (branch)">
        <Icon.branch size={14} /> <span className="attemptname">{label}</span> <span className="attemptcaret"><Icon.chevron size={11} /></span>
      </button>
      {open && (
        <div className="attemptmenu">
          <div className="attemptmenu-hd">Attempts</div>
          {branches.map((b) => (
            <button key={b} className={b === props.current ? "attemptitem cur" : "attemptitem"} disabled={b === props.current} onClick={() => go(b, false)}>
              <Icon.branch size={13} /> <span className="attemptname">{b}</span>{b === props.current && <span className="curtag">current</span>}
            </button>
          ))}
          <div className="attemptmenu-sep" />
          <button className="attemptitem new" onClick={newAttempt}><Icon.plus size={13} /> New attempt…</button>
        </div>
      )}
    </div>
  );
}
