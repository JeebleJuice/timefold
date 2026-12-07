# Timefold

Timefold is a local-first desktop application for investigating how a Git repository became what it is. It reconstructs file state at every commit, preserves file identity through detected renames, and presents history as a stable architectural map instead of only a commit list.

This repository currently contains the first vertical slice:

- read-only Git history analysis through the installed `git` command;
- additions, modifications, deletions, and rename tracking;
- an interactive commit timeline with playback;
- a stable, scroll-contained directory-and-file map;
- a module relationship view built from repeated co-change evidence;
- path and contributor filters;
- per-file commit history with the exact unified patch for each change; and
- a before/after snapshot comparison grouped by module, with added, removed,
  moved, and modified files opening their full range diff.

The browser build uses a small demo repository because browsers cannot read arbitrary local Git repositories. The Tauri desktop build invokes the native analyzer and never checks out, modifies, or writes to the selected repository.

## Requirements

- Node.js 22 or newer
- npm
- Rust toolchain
- Git
- Tauri 2 system dependencies for desktop development

## Development

```bash
npm install
npm run dev
```

The browser preview opens with demo data. To analyze a real local repository, run the desktop shell:

```bash
npm run desktop
```

Enter an absolute repository path and choose **Open repository**.

To compare snapshots, pin one point from **Compare points**, move the timeline,
and open **Compare**. The comparison map keeps the two repository states aligned
and groups changed files by module. Select any changed row to inspect the actual
Git patch across the selected range. In the regular structure view, select a
file and then a commit in its history to inspect only that commit's patch.

## Linux AppImage

Install Tauri's native Fedora prerequisites once:

```bash
sudo dnf install webkit2gtk4.1-devel libsoup3-devel
```

Build only the portable AppImage with:

```bash
npm run desktop:appimage
```

The artifact is written under `src-tauri/target/release/bundle/appimage/`.
Copy it to `~/Programs/Timefold.AppImage`, make it executable, and launch it
directly or from the Timefold desktop entry. The full desktop build continues
to produce both RPM and AppImage bundles:

```bash
npm run desktop:build
```

To build the AppImage and install or refresh the local launcher in one step:

```bash
npm run desktop:install
```

The installer keeps the versioned build artifact in the repository, copies the
newest AppImage to `~/Programs/Timefold.AppImage`, installs its icon, and creates
`~/.local/share/applications/timefold.desktop`.

## Release notes from a comparison

In the desktop app, open a Git repository, pin a commit in **Compare points**,
and move to a different commit. Choose **Draft release notes in Stage** to open
the exact range from older to newer in Stage’s Release notes screen. The
handoff includes Timefold’s counts for added, removed, modified, and moved
files, the most changed areas, and representative old and new paths for
moves. Stage uses that comparison to organize the draft and includes it as
a separate section in the exported Markdown. Commit subjects support the
release claims. Timefold’s repository analysis and comparison run locally.

Install Stage with Release notes first. Timefold uses the local
`~/Programs/Stage.AppImage` launcher when present and otherwise looks for
`stage` on your PATH.

## Verification

```bash
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

## Architecture

```text
Local repository (read-only)
  → git log with name-status and rename detection
  → Rust parser and typed commit model
  → Tauri command boundary
  → React snapshot reconstruction
  → stable map, timeline, visual snapshot comparison, and file inspector
  → on-demand, read-only Git patches for a commit or comparison range
```

The current layout deliberately leaves empty space when files disappear and reuses identity when Git detects a rename. This is the first step toward spatial continuity; a later layout engine will persist coordinates in a cache rather than deriving them during each render.

The relationship view groups files by top-level module and connects modules that repeatedly changed in the same commits. These are deliberately labelled as co-change relationships, not source-code dependencies. The fifteen largest visible modules are shown when a repository has a very wide top level; filters can narrow the graph further.

## Current boundaries

- The active branch's first-parent history is analyzed so each reconstructed state is coherent. Branch switching and merge-parent comparison are not implemented yet.
- Filenames must be valid UTF-8. Paths containing tabs or newlines are outside the initial parser contract.
- Rename identity depends on Git's similarity detection.
- Analysis is recomputed in memory and is not yet cached in SQLite.
- The map represents directories and files, not semantic symbols or imports.
- Large textual patches are capped before crossing the desktop boundary; binary changes are identified but do not have a line-oriented preview.
- Linux packaging produces RPM and AppImage bundles; release signing and broader distribution checks are not configured yet.

## Next milestones

1. Move snapshot reconstruction into the analysis layer and cache results incrementally in SQLite.
2. Add refs, tags, branch selection, exclusions, and analysis progress for larger repositories.
3. Persist stable spatial coordinates and add zoomable module grouping.
4. Add split and inline diff modes, whitespace controls, and syntax highlighting.
5. Save milestones and guided project stories.
6. Add privacy-aware self-contained web export.
