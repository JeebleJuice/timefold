import { describe, expect, it } from "vitest";
import { comparisonEntries, comparisonForRelease, compareSnapshots, fileHistory, fileTimeline, snapshotAt } from "./history";
import { demoAnalysis } from "./demo";

describe("repository history", () => {
  it("reconstructs files at a point in time", () => {
    expect(snapshotAt(demoAnalysis, 0).files.map((file) => file.path)).toContain("src/git.ts");
    expect(snapshotAt(demoAnalysis, 2).files.map((file) => file.path)).toContain("src/analysis/git.ts");
    expect(snapshotAt(demoAnalysis, 2).files.map((file) => file.path)).not.toContain("src/git.ts");
  });

  it("keeps a file identity across a rename", () => {
    const before = snapshotAt(demoAnalysis, 1).files.find((file) => file.path === "src/git.ts");
    const after = snapshotAt(demoAnalysis, 2).files.find((file) => file.path === "src/analysis/git.ts");
    expect(after?.id).toBe(before?.id);
    expect(fileHistory(demoAnalysis.commits, after!).length).toBe(3);
  });

  it("describes changes between two points", () => {
    const result = compareSnapshots(snapshotAt(demoAnalysis, 1), snapshotAt(demoAnalysis, 3));
    expect(result.added.map((file) => file.path)).toContain("src/ui/Timeline.tsx");
    expect(result.moved.map((file) => file.path)).toContain("src/analysis/git.ts");
  });

  it("keeps the exact file change attached to each history entry", () => {
    const file = snapshotAt(demoAnalysis, 3).files.find((candidate) => candidate.path === "src/analysis/git.ts")!;
    const timeline = fileTimeline(demoAnalysis.commits, file);
    expect(timeline.map(({ change }) => change.kind)).toContain("renamed");
    expect(timeline.find(({ change }) => change.kind === "renamed")?.change.previousPath).toBe("src/git.ts");
  });

  it("produces stable, inspectable rows for a snapshot comparison", () => {
    const entries = comparisonEntries(snapshotAt(demoAnalysis, 1), snapshotAt(demoAnalysis, 3));
    expect(entries.find(({ kind }) => kind === "moved")).toMatchObject({
      before: { path: "src/git.ts" },
      after: { path: "src/analysis/git.ts" },
    });
    expect(entries.filter(({ kind }) => kind === "added").map(({ after }) => after?.path)).toContain("src/ui/Timeline.tsx");
    expect(entries.at(-1)?.kind).toBe("unchanged");
  });

  it("carries the same comparison counts and original paths into a release", () => {
    const before = snapshotAt(demoAnalysis, 1);
    const after = snapshotAt(demoAnalysis, 3);
    const ui = compareSnapshots(before, after);
    const report = comparisonForRelease(before, after);
    expect([report.added, report.removed, report.modified, report.moved]).toEqual(
      [ui.added.length, ui.removed.length, ui.modified.length, ui.moved.length],
    );
    expect(report.moves).toContainEqual({ from: "src/git.ts", to: "src/analysis/git.ts" });
    expect(report.areas[0].count).toBeGreaterThanOrEqual(report.areas.at(-1)!.count);
    expect(comparisonForRelease(after, before).moves).toContainEqual({ from: "src/analysis/git.ts", to: "src/git.ts" });
  });
});
