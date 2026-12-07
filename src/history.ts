import type { Commit, ComparedFile, ComparisonKind, FileChange, FileState, ReleaseComparison, RepositoryAnalysis, Snapshot } from "./types";

const extensionOf = (path: string) => {
  const name = path.split("/").at(-1) ?? path;
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "file";
};

const directoryOf = (path: string) => path.includes("/") ? path.split("/")[0] : "root";

export function snapshotAt(analysis: RepositoryAnalysis, commitIndex: number): Snapshot {
  const files = new Map<string, FileState>();
  const identities = new Map<string, string>();
  let nextId = 0;

  analysis.commits.slice(0, commitIndex + 1).forEach((commit, index) => {
    for (const change of commit.changes) {
      if (change.kind === "deleted") {
        files.delete(change.path);
        identities.delete(change.path);
        continue;
      }

      if (change.kind === "renamed" && change.previousPath) {
        const existing = files.get(change.previousPath);
        files.delete(change.previousPath);
        const id = existing?.id ?? identities.get(change.previousPath) ?? `file-${nextId++}`;
        identities.set(change.path, id);
        files.set(change.path, {
          ...(existing ?? {
            id,
            createdAt: index,
            changes: 0,
          }),
          id,
          path: change.path,
          directory: directoryOf(change.path),
          extension: extensionOf(change.path),
          changes: (existing?.changes ?? 0) + 1,
          lastChangedAt: index,
          lastKind: change.kind,
        });
        continue;
      }

      const existing = files.get(change.path);
      const id = existing?.id ?? identities.get(change.path) ?? `file-${nextId++}`;
      identities.set(change.path, id);
      files.set(change.path, {
        ...(existing ?? { id, createdAt: index, changes: 0 }),
        id,
        path: change.path,
        directory: directoryOf(change.path),
        extension: extensionOf(change.path),
        changes: (existing?.changes ?? 0) + 1,
        lastChangedAt: index,
        lastKind: change.kind,
      });
    }
  });

  return {
    files: [...files.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })),
    changedPaths: new Set(analysis.commits[commitIndex]?.changes.flatMap((change) => [change.path, change.previousPath ?? ""]) ?? []),
  };
}

export function fileHistory(commits: Commit[], file: FileState): Commit[] {
  return fileTimeline(commits, file).map((entry) => entry.commit);
}

export function fileTimeline(commits: Commit[], file: FileState): { commit: Commit; change: FileChange }[] {
  const knownPaths = new Set([file.path]);
  const entries: { commit: Commit; change: FileChange }[] = [];
  for (let index = commits.length - 1; index >= 0; index -= 1) {
    const commit = commits[index];
    const change = commit.changes.find((candidate) =>
      knownPaths.has(candidate.path) || Boolean(candidate.previousPath && knownPaths.has(candidate.previousPath)),
    );
    if (change) {
      entries.push({ commit, change });
      if (change.kind === "renamed" && knownPaths.has(change.path) && change.previousPath) {
        knownPaths.add(change.previousPath);
      }
    }
  }
  return entries.reverse();
}

export function compareSnapshots(before: Snapshot, after: Snapshot) {
  const beforeById = new Map(before.files.map((file) => [file.id, file]));
  const afterById = new Map(after.files.map((file) => [file.id, file]));
  return {
    added: after.files.filter((file) => !beforeById.has(file.id)),
    removed: before.files.filter((file) => !afterById.has(file.id)),
    moved: after.files.filter((file) => {
      const previous = beforeById.get(file.id);
      return previous && previous.path !== file.path;
    }),
    modified: after.files.filter((file) => {
      const previous = beforeById.get(file.id);
      return previous && previous.path === file.path && previous.changes !== file.changes;
    }),
  };
}

export function comparisonEntries(before: Snapshot, after: Snapshot): ComparedFile[] {
  const beforeById = new Map(before.files.map((file) => [file.id, file]));
  const afterById = new Map(after.files.map((file) => [file.id, file]));
  const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
  return [...ids].map((id) => {
    const previous = beforeById.get(id);
    const current = afterById.get(id);
    const kind: ComparisonKind = !previous ? "added"
      : !current ? "removed"
        : previous.path !== current.path ? "moved"
          : previous.changes !== current.changes ? "modified"
            : "unchanged";
    return { id, kind, before: previous, after: current };
  }).sort((a, b) => {
    const order: Record<ComparisonKind, number> = { added: 0, removed: 1, moved: 2, modified: 3, unchanged: 4 };
    return order[a.kind] - order[b.kind]
      || (a.after?.path ?? a.before?.path ?? "").localeCompare(b.after?.path ?? b.before?.path ?? "");
  });
}

export function comparisonForRelease(before: Snapshot, after: Snapshot): ReleaseComparison {
  const compared = compareSnapshots(before, after);
  const oldPaths = new Map(before.files.map((file) => [file.id, file.path]));
  const usablePath = (path: string) => path === "." || (
    path.trim() === path && Array.from(path).length <= 300 &&
    !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(path) &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
  const areas = new Map<string, number>();
  for (const files of [compared.added, compared.removed, compared.modified, compared.moved]) {
    for (const file of files) {
      const area = file.path.includes("/") ? file.path.split("/")[0] : ".";
      if (usablePath(area)) areas.set(area, (areas.get(area) ?? 0) + 1);
    }
  }
  return {
    added: compared.added.length,
    removed: compared.removed.length,
    modified: compared.modified.length,
    moved: compared.moved.length,
    areas: [...areas].map(([path, count]) => ({ path, count }))
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path)).slice(0, 6),
    moves: compared.moved.flatMap(({ id, path: to }) => {
      const from = oldPaths.get(id);
      return from && usablePath(from) && usablePath(to) ? [{ from, to }] : [];
    }).sort((a, b) => a.from.localeCompare(b.from)).slice(0, 8),
  };
}
