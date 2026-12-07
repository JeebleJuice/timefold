import { useEffect } from "react";
import { FileCode2, GitCommitHorizontal, LoaderCircle, X } from "lucide-react";
import { parsePatch } from "../diff";
import type { FileDiff } from "../types";

export interface DiffTarget {
  path: string;
  previousPath?: string;
  commit: string;
  shortCommit: string;
  subject: string;
  base?: string;
  shortBase?: string;
  scope: "commit" | "range";
}

interface Props {
  target: DiffTarget;
  diff?: FileDiff;
  loading: boolean;
  error?: string;
  onClose: () => void;
}

export function DiffViewer({ target, diff, loading, error, onClose }: Props) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const lines = diff ? parsePatch(diff.patch) : [];
  return <div className="diff-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="diff-viewer" role="dialog" aria-modal="true" aria-label={`Changes to ${target.path}`}>
      <header className="diff-header">
        <div className="diff-title"><FileCode2 size={18} /><div><span className="eyebrow">{target.scope === "range" ? "Snapshot comparison" : "Commit change"}</span><h2>{target.path}</h2>{target.previousPath && target.previousPath !== target.path && <p>{target.previousPath} → {target.path}</p>}</div></div>
        <div className="diff-meta"><GitCommitHorizontal size={14} /><code>{target.shortBase ? `${target.shortBase} → ` : ""}{target.shortCommit}</code><span>{target.subject}</span></div>
        {diff && <div className="diff-stats"><span className="diff-add">+{diff.additions}</span><span className="diff-remove">−{diff.deletions}</span>{diff.truncated && <span>truncated</span>}</div>}
        <button className="icon-button" onClick={onClose} aria-label="Close diff"><X size={18} /></button>
      </header>
      <div className="diff-body" aria-live="polite">
        {loading && <div className="diff-state"><LoaderCircle className="spin" size={24} /><span>Reading Git objects…</span></div>}
        {error && <div className="diff-state is-error"><strong>Could not load this diff</strong><span>{error}</span></div>}
        {!loading && !error && diff?.binary && !diff.patch && <div className="diff-state"><strong>Binary file changed</strong><span>Git cannot render a line-oriented patch for this file.</span></div>}
        {!loading && !error && diff && !diff.patch && !diff.binary && <div className="diff-state"><strong>No textual changes</strong><span>The selected file has no patch in this range.</span></div>}
        {!loading && !error && lines.length > 0 && <div className="patch" role="table" aria-label="Unified Git diff">
          {lines.map((line, index) => <div className={`patch-line patch-${line.kind}`} role="row" key={`${index}-${line.text}`}>
            <span className="line-number" role="cell">{line.oldLine ?? ""}</span><span className="line-number" role="cell">{line.newLine ?? ""}</span><code role="cell">{line.text || " "}</code>
          </div>)}
        </div>}
      </div>
    </section>
  </div>;
}
