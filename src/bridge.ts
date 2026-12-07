import { demoAnalysis } from "./demo";
import type { FileDiff, ReleaseComparison, RepositoryAnalysis } from "./types";

export const isDesktop = () => "__TAURI_INTERNALS__" in window;

export async function analyzeRepository(path: string): Promise<RepositoryAnalysis> {
  if (!isDesktop()) {
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    return { ...demoAnalysis, root: path.trim() || demoAnalysis.root };
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<RepositoryAnalysis>("analyze_repository", { path });
}

export async function openStageRelease(path: string, base: string, head: string, comparison: ReleaseComparison): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_stage_release", { path, base, head, comparison });
}

export async function readFileDiff(
  repository: string,
  commit: string,
  path: string,
  previousPath?: string,
  base?: string,
): Promise<FileDiff> {
  if (!isDesktop()) {
    const oldPath = previousPath ?? path;
    return {
      patch: `diff --git a/${oldPath} b/${path}\n--- a/${oldPath}\n+++ b/${path}\n@@ -12,4 +12,7 @@\n export function buildSnapshot(history) {\n-  return history.at(-1);\n+  const identities = trackFileIdentity(history);\n+  return reconstructSnapshot(history, identities);\n }\n+\n+export const snapshotVersion = 2;`,
      additions: 4,
      deletions: 1,
      binary: false,
      truncated: false,
    };
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<FileDiff>("read_file_diff", { repository, commit, path, previousPath, base });
}
