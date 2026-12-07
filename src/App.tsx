import { useEffect, useMemo, useState } from "react";
import { Activity, Boxes, CircleDot, Eye, GitBranch, GitCompareArrows, History, LayoutGrid, Network, Pause, Play, Search, Sparkles, X } from "lucide-react";
import { analyzeRepository, isDesktop, openStageRelease, readFileDiff } from "./bridge";
import { demoAnalysis } from "./demo";
import { comparisonForRelease, compareSnapshots, fileHistory, fileTimeline, snapshotAt } from "./history";
import type { ChangeKind, ComparedFile, FileDiff, FileState, RepositoryAnalysis, Snapshot } from "./types";
import { RepositoryMap } from "./components/RepositoryMap";
import { SystemMap } from "./components/SystemMap";
import { ComparisonMap } from "./components/ComparisonMap";
import { DiffViewer, type DiffTarget } from "./components/DiffViewer";
import { buildDirectoryRelationships } from "./relationships";

function ReleaseHandoff({ repository, older, newer, before, after }: {
  repository: string; older: string; newer: string; before: Snapshot; after: Snapshot;
}) {
  const [opening, setOpening] = useState(false);
  const [message, setMessage] = useState("");

  async function send() {
    setOpening(true);
    setMessage("");
    try {
      await openStageRelease(repository, older, newer, comparisonForRelease(before, after));
      setMessage("Sent this range and its file comparison to Stage.");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : String(reason));
    } finally { setOpening(false); }
  }

  return <div className="release-handoff">
    <button onClick={() => void send()} disabled={opening}>{opening ? "Opening Stage…" : "Draft release notes in Stage"}</button>
    <p>Release range <code>{older.slice(0, 7)}</code> → <code>{newer.slice(0, 7)}</code></p>
    {message && <p role="status">{message}</p>}
  </div>;
}

const dateLabel = (value: string) => new Intl.DateTimeFormat("en", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
const statusForChange = (kind: ChangeKind) => ({ added: "Added", modified: "Modified", deleted: "Deleted", renamed: "Renamed" })[kind];
const queryIndex = (key: string, maximum: number) => {
  const raw = new URLSearchParams(window.location.search).get(key);
  const parsed = raw === null ? Number.NaN : Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= maximum ? parsed : undefined;
};

export default function App() {
  const [analysis, setAnalysis] = useState<RepositoryAnalysis>(demoAnalysis);
  const [index, setIndex] = useState(() => queryIndex("at", analysis.commits.length - 1) ?? analysis.commits.length - 1);
  const [path, setPath] = useState("/home/jeeblejuice/Dev/timefold");
  const [pathQuery, setPathQuery] = useState("");
  const [author, setAuthor] = useState("all");
  const [selected, setSelected] = useState<FileState>();
  const [compareIndex, setCompareIndex] = useState<number | undefined>(() => queryIndex("compare", analysis.commits.length - 1));
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [realRepository, setRealRepository] = useState(false);
  const [error, setError] = useState("");
  const [diffTarget, setDiffTarget] = useState<DiffTarget>();
  const [fileDiff, setFileDiff] = useState<FileDiff>();
  const [diffError, setDiffError] = useState("");
  const [diffLoading, setDiffLoading] = useState(false);
  const [view, setView] = useState<"structure" | "relationships" | "comparison">(() => {
    const requested = new URLSearchParams(window.location.search).get("view");
    return requested === "relationships" || requested === "comparison" ? requested : "structure";
  });

  const current = analysis.commits[index];
  const snapshot = useMemo(() => snapshotAt(analysis, index), [analysis, index]);
  const authors = useMemo(() => [...new Set(analysis.commits.map((commit) => commit.author))], [analysis]);
  const authorFiles = author === "all" ? snapshot.files : snapshot.files.filter((file) => fileHistory(analysis.commits.slice(0, index + 1), file).some((commit) => commit.author === author));
  const visibleFiles = authorFiles.filter((file) => file.path.toLowerCase().includes(pathQuery.toLowerCase()));
  const selectedState = selected ? snapshot.files.find((file) => file.id === selected.id) : undefined;
  const selectedHistory = selectedState ? fileTimeline(analysis.commits.slice(0, index + 1), selectedState).slice().reverse() : [];
  const beforeIndex = compareIndex === undefined ? undefined : Math.min(index, compareIndex);
  const afterIndex = compareIndex === undefined ? undefined : Math.max(index, compareIndex);
  const beforeSnapshot = useMemo(() => beforeIndex === undefined ? undefined : snapshotAt(analysis, beforeIndex), [analysis, beforeIndex]);
  const afterSnapshot = useMemo(() => afterIndex === undefined ? undefined : snapshotAt(analysis, afterIndex), [analysis, afterIndex]);
  const comparison = beforeSnapshot && afterSnapshot ? compareSnapshots(beforeSnapshot, afterSnapshot) : undefined;
  const start = beforeIndex === undefined ? undefined : analysis.commits[beforeIndex];
  const end = afterIndex === undefined ? undefined : analysis.commits[afterIndex];
  const relationships = useMemo(
    () => buildDirectoryRelationships(visibleFiles, analysis.commits.slice(0, index + 1)),
    [visibleFiles, analysis.commits, index],
  );

  useEffect(() => {
    if (!playing || index >= analysis.commits.length - 1) {
      if (index >= analysis.commits.length - 1) setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setIndex((value) => value + 1), 1100);
    return () => window.clearTimeout(timer);
  }, [playing, index, analysis.commits.length]);

  useEffect(() => {
    if (compareIndex !== undefined && compareIndex !== index) setView("comparison");
    if ((compareIndex === undefined || compareIndex === index) && view === "comparison") setView("structure");
  }, [compareIndex, index]);

  useEffect(() => {
    if (!diffTarget) return;
    let active = true;
    setDiffLoading(true); setDiffError(""); setFileDiff(undefined);
    void readFileDiff(analysis.root, diffTarget.commit, diffTarget.path, diffTarget.previousPath, diffTarget.base)
      .then((result) => { if (active) setFileDiff(result); })
      .catch((reason) => { if (active) setDiffError(reason instanceof Error ? reason.message : String(reason)); })
      .finally(() => { if (active) setDiffLoading(false); });
    return () => { active = false; };
  }, [analysis.root, diffTarget]);

  async function openRepository() {
    setLoading(true); setError(""); setPlaying(false);
    try {
      const next = await analyzeRepository(path);
      if (!next.commits.length) throw new Error("The repository has no commits yet.");
      setAnalysis(next); setIndex(next.commits.length - 1); setSelected(undefined); setCompareIndex(undefined); setDiffTarget(undefined); setRealRepository(isDesktop());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setLoading(false); }
  }

  function inspectComparison(entry: ComparedFile) {
    if (!start || !end || start.hash === end.hash) return;
    const path = entry.after?.path ?? entry.before?.path;
    if (!path) return;
    setDiffTarget({
      path,
      previousPath: entry.before?.path,
      commit: end.hash,
      shortCommit: end.shortHash,
      subject: `${start.subject} → ${end.subject}`,
      base: start.hash,
      shortBase: start.shortHash,
      scope: "range",
    });
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-symbol"><History size={20} /></div><div><strong>TIMEFOLD</strong><span>Repository archaeology</span></div></div>
        <div className="repo-path"><CircleDot size={15} /><input aria-label="Repository path" value={path} onChange={(event) => setPath(event.target.value)} onKeyDown={(event) => event.key === "Enter" && openRepository()} /><button onClick={openRepository} disabled={loading}>{loading ? "Reading…" : "Open repository"}</button></div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <section className="workspace">
        <aside className="left-panel scroll-panel">
          <div className="eyebrow">Repository</div>
          <h1>{analysis.name}</h1>
          <div className="branch"><GitBranch size={15} /> {analysis.branch}<span>{analysis.commits.length} commits</span></div>

          <div className="panel-section"><label>Filter paths</label><div className="search"><Search size={15} /><input value={pathQuery} onChange={(event) => setPathQuery(event.target.value)} placeholder="src, tests, .rs…" /></div></div>
          {pathQuery && <button className="active-filter" aria-label={`Clear path filter ${pathQuery}`} onClick={() => setPathQuery("")}><span>{pathQuery}</span><X size={13} /></button>}
          <div className="panel-section"><label>Contributor</label><select value={author} onChange={(event) => setAuthor(event.target.value)}><option value="all">Everyone</option>{authors.map((name) => <option key={name}>{name}</option>)}</select></div>

          <div className="panel-section legend"><label>File language</label>{Object.entries({ TypeScript: "#6394ff", Rust: "#ed815e", Styles: "#dd6fba", Docs: "#7bc5ae", Other: "#7d8996" }).map(([name, color]) => <span key={name}><i style={{ background: color }} />{name}</span>)}</div>

          <div className="repository-facts">
            <div><strong>{visibleFiles.length}</strong><span>files</span></div>
            <div><strong>{relationships.nodes.length}</strong><span>modules</span></div>
            <div><strong>{relationships.links.length}</strong><span>links</span></div>
          </div>

          <div className="compare-card">
            <div><Boxes size={16} /><strong>Compare points</strong></div>
            {compareIndex === undefined ? <><p>Pin this moment, then travel to another commit.</p><button onClick={() => setCompareIndex(index)}>Pin {current?.shortHash}</button></> : <><p>From <b>{start?.shortHash}</b> to <b>{end?.shortHash}</b></p><div className="comparison-counts"><span>+{comparison?.added.length}</span><span>−{comparison?.removed.length}</span><span>↝{comparison?.moved.length}</span><span>~{comparison?.modified.length}</span></div><button onClick={() => { setCompareIndex(undefined); setView("structure"); }}>Clear comparison</button>
              {realRepository && beforeSnapshot && afterSnapshot && start && end && start.hash !== end.hash && <ReleaseHandoff
                key={`${analysis.root}:${start.hash}:${end.hash}`} repository={analysis.root} older={start.hash} newer={end.hash}
                before={beforeSnapshot} after={afterSnapshot} />}
            </>}
          </div>
        </aside>

        <section className="main-stage">
          <div className="stage-heading">
            <div><span className="eyebrow">{view === "comparison" ? "Snapshot comparison" : "Repository landscape"}</span><h2>{view === "comparison" && start && end ? `${start.shortHash} → ${end.shortHash}` : `${visibleFiles.length} files across ${relationships.nodes.length} modules`}</h2></div>
            <div className="stage-actions">
              <div className="view-switch" aria-label="Visualization mode">
                <button className={view === "structure" ? "active" : ""} aria-pressed={view === "structure"} onClick={() => setView("structure")}><LayoutGrid size={14} />Structure</button>
                <button className={view === "relationships" ? "active" : ""} aria-pressed={view === "relationships"} onClick={() => setView("relationships")}><Network size={14} />Relationships</button>
                <button className={view === "comparison" ? "active" : ""} aria-pressed={view === "comparison"} disabled={!beforeSnapshot || !afterSnapshot || start?.hash === end?.hash} onClick={() => setView("comparison")}><GitCompareArrows size={14} />Compare</button>
              </div>
              <div className="commit-badge"><Activity size={12} /><span>{current?.changes.length ?? 0}</span> changed now</div>
            </div>
          </div>
          <div className="visualization-viewport">
            {view === "structure" && <RepositoryMap files={visibleFiles} changedPaths={snapshot.changedPaths} selectedId={selectedState?.id} query="" onSelect={setSelected} />}
            {view === "relationships" && <SystemMap files={visibleFiles} commits={analysis.commits.slice(0, index + 1)} changedPaths={snapshot.changedPaths} selectedId={selectedState?.id} onSelect={setSelected} onDirectorySelect={(directory) => setPathQuery(directory === "root" ? "" : `${directory}/`)} />}
            {view === "comparison" && beforeSnapshot && afterSnapshot && start && end && <ComparisonMap before={beforeSnapshot} after={afterSnapshot} beforeCommit={start} afterCommit={end} query={pathQuery} onInspect={inspectComparison} />}
          </div>

          <div className="timeline-panel">
            <div className="commit-summary"><button className="play" aria-label={playing ? "Pause history" : "Play history"} onClick={() => { if (index >= analysis.commits.length - 1) setIndex(0); setPlaying((value) => !value); }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button><div className="commit-dot" /><div><strong>{current?.subject}</strong><span>{current?.author} · {current && dateLabel(current.date)}</span></div><code>{current?.shortHash}</code></div>
            <div className="range-wrap"><input type="range" min={0} max={Math.max(0, analysis.commits.length - 1)} value={index} onChange={(event) => { setPlaying(false); setIndex(Number(event.target.value)); }} /><div className="range-labels"><span>{analysis.commits[0] && dateLabel(analysis.commits[0].date)}</span><span>{index + 1} / {analysis.commits.length}</span><span>{current && dateLabel(current.date)}</span></div></div>
          </div>
        </section>

        <aside className="inspector">
          {selectedState ? <>
            <div className="eyebrow">File history</div><h2>{selectedState.path.split("/").at(-1)}</h2><p className="full-path">{selectedState.path}</p>
            <div className="file-stats"><div><span>{selectedState.changes}</span>changes</div><div><span>{selectedHistory.length}</span>commits</div></div>
            <p className="inspector-hint">Select a commit to inspect the exact patch for this file.</p>
            <div className="history-list">{selectedHistory.map(({ commit, change }) => <button key={commit.hash} onClick={() => {
              setIndex(analysis.commits.indexOf(commit));
              setDiffTarget({ path: change.path, previousPath: change.previousPath, commit: commit.hash, shortCommit: commit.shortHash, subject: commit.subject, scope: "commit" });
            }}><i className={`change-${change.kind}`} /><div><strong>{commit.subject}</strong><span>{statusForChange(change.kind)} · {commit.author} · {dateLabel(commit.date)}</span></div><Eye size={14} /></button>)}</div>
          </> : <div className="empty-inspector"><Sparkles size={27} /><h2>Follow a file</h2><p>Select any tile to trace its changes and moves through the repository.</p></div>}
        </aside>
      </section>
      {diffTarget && <DiffViewer target={diffTarget} diff={fileDiff} loading={diffLoading} error={diffError} onClose={() => setDiffTarget(undefined)} />}
    </main>
  );
}
