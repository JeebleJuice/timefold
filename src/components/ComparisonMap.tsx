import { ArrowRight, Eye, GitCompareArrows } from "lucide-react";
import { comparisonEntries } from "../history";
import type { Commit, ComparedFile, ComparisonKind, Snapshot } from "../types";

interface Props {
  before: Snapshot;
  after: Snapshot;
  beforeCommit: Commit;
  afterCommit: Commit;
  query: string;
  onInspect: (entry: ComparedFile) => void;
}

const statusLabel: Record<ComparisonKind, string> = {
  added: "Added", removed: "Removed", modified: "Modified", moved: "Moved", unchanged: "Unchanged",
};

const locationOf = (entry: ComparedFile) => (entry.after ?? entry.before)?.directory ?? "root";
const nameOf = (path?: string) => path?.split("/").at(-1) ?? "—";

export function ComparisonMap({ before, after, beforeCommit, afterCommit, query, onInspect }: Props) {
  const entries = comparisonEntries(before, after).filter((entry) => {
    if (!query) return true;
    const needle = query.toLowerCase();
    return entry.before?.path.toLowerCase().includes(needle) || entry.after?.path.toLowerCase().includes(needle);
  });
  const changed = entries.filter((entry) => entry.kind !== "unchanged");
  const groups = new Map<string, ComparedFile[]>();
  for (const entry of changed) groups.set(locationOf(entry), [...(groups.get(locationOf(entry)) ?? []), entry]);
  const counts = (kind: ComparisonKind) => entries.filter((entry) => entry.kind === kind).length;

  return <div className="comparison-map">
    <div className="comparison-summary">
      <div className="snapshot-heading"><span>Before</span><strong>{beforeCommit.shortHash}</strong><small>{beforeCommit.subject}</small></div>
      <div className="comparison-legend" aria-label="Comparison summary">
        {(["added", "removed", "moved", "modified"] as ComparisonKind[]).map((kind) => <span className={`status-${kind}`} key={kind}><i />{counts(kind)} {statusLabel[kind].toLowerCase()}</span>)}
      </div>
      <div className="snapshot-heading is-after"><span>After</span><strong>{afterCommit.shortHash}</strong><small>{afterCommit.subject}</small></div>
    </div>

    <div className="comparison-scroll">
      {changed.length === 0 && <div className="map-empty"><GitCompareArrows size={25} /><span>No structural changes in this selection.</span><small>Move farther along the timeline or clear the path filter.</small></div>}
      {[...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([directory, files]) => <section className="comparison-region" key={directory}>
        <header><span>{directory}</span><small>{files.length} changed</small></header>
        <div className="comparison-columns" aria-hidden="true"><span>{beforeCommit.shortHash}</span><span>Change</span><span>{afterCommit.shortHash}</span></div>
        {files.map((entry) => {
          const actionable = entry.kind !== "unchanged";
          return <button className={`comparison-row status-${entry.kind}`} key={entry.id} disabled={!actionable} onClick={() => onInspect(entry)}>
            <span className="comparison-file"><strong>{nameOf(entry.before?.path)}</strong><small>{entry.before?.path ?? "Not present"}</small></span>
            <span className="comparison-change"><i /><b>{statusLabel[entry.kind]}</b><ArrowRight size={13} /></span>
            <span className="comparison-file is-after"><strong>{nameOf(entry.after?.path)}</strong><small>{entry.after?.path ?? "Not present"}</small></span>
            {actionable && <Eye className="comparison-eye" size={14} aria-hidden="true" />}
          </button>;
        })}
      </section>)}
      {changed.length > 0 && <p className="unchanged-note">{counts("unchanged")} unchanged files stay in the same position and are intentionally hidden here.</p>}
    </div>
  </div>;
}
