use serde::Serialize;
use std::{path::{Path, PathBuf}, process::Command};

const RECORD_SEPARATOR: char = '\u{001e}';
const FIELD_SEPARATOR: char = '\u{001f}';

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RepositoryAnalysis {
    name: String,
    root: String,
    branch: String,
    commits: Vec<Commit>,
    analyzed_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Commit {
    hash: String,
    short_hash: String,
    parents: Vec<String>,
    author: String,
    email: String,
    date: String,
    subject: String,
    decorations: Vec<String>,
    changes: Vec<FileChange>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileChange {
    kind: ChangeKind,
    path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous_path: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileDiff {
    patch: String,
    additions: usize,
    deletions: usize,
    binary: bool,
    truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum ChangeKind { Added, Modified, Deleted, Renamed }

fn git(repo: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(args)
        .output()
        .map_err(|error| format!("Could not start Git: {error}"))?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_owned();
        return Err(if message.is_empty() { "Git could not read this repository.".into() } else { message });
    }
    String::from_utf8(output.stdout).map_err(|_| "Git returned text that is not valid UTF-8.".into())
}

fn parse_change(line: &str) -> Option<FileChange> {
    let mut fields = line.split('\t');
    let status = fields.next()?;
    let first = fields.next()?.to_owned();
    let code = status.chars().next()?;
    match code {
        'A' => Some(FileChange { kind: ChangeKind::Added, path: first, previous_path: None }),
        'D' => Some(FileChange { kind: ChangeKind::Deleted, path: first, previous_path: None }),
        'R' => Some(FileChange { kind: ChangeKind::Renamed, path: fields.next()?.to_owned(), previous_path: Some(first) }),
        'C' => Some(FileChange { kind: ChangeKind::Added, path: fields.next()?.to_owned(), previous_path: None }),
        _ => Some(FileChange { kind: ChangeKind::Modified, path: first, previous_path: None }),
    }
}

fn parse_log(output: &str) -> Result<Vec<Commit>, String> {
    output.split(RECORD_SEPARATOR).filter(|record| !record.trim().is_empty()).map(|record| {
        let record = record.trim_matches('\n');
        let mut lines = record.lines();
        let header = lines.next().ok_or("Git returned an incomplete commit record.")?;
        let fields: Vec<&str> = header.split(FIELD_SEPARATOR).collect();
        if fields.len() != 8 { return Err("Git returned an unexpected commit header.".into()); }
        Ok(Commit {
            hash: fields[0].to_owned(),
            short_hash: fields[1].to_owned(),
            parents: fields[2].split_whitespace().map(str::to_owned).collect(),
            author: fields[3].to_owned(),
            email: fields[4].to_owned(),
            date: fields[5].to_owned(),
            subject: fields[6].to_owned(),
            decorations: fields[7].split(',').map(str::trim).filter(|value| !value.is_empty()).map(str::to_owned).collect(),
            changes: lines.filter(|line| !line.is_empty()).filter_map(parse_change).collect(),
        })
    }).collect()
}

fn repository_root(path: &str) -> Result<PathBuf, String> {
    if path.trim().is_empty() { return Err("Choose a repository path first.".into()); }
    let candidate = Path::new(path).canonicalize().map_err(|_| "That path does not exist or cannot be read.".to_string())?;
    let root = git(&candidate, &["rev-parse", "--show-toplevel"])?;
    Path::new(root.trim()).canonicalize().map_err(|_| "Git reported a repository root that cannot be read.".into())
}

#[tauri::command]
fn analyze_repository(path: String) -> Result<RepositoryAnalysis, String> {
    let root = repository_root(&path)?;
    let branch = git(&root, &["branch", "--show-current"]).map(|value| {
        let value = value.trim().to_owned();
        if value.is_empty() { "detached HEAD".into() } else { value }
    })?;
    let format = format!("{RECORD_SEPARATOR}%H{FIELD_SEPARATOR}%h{FIELD_SEPARATOR}%P{FIELD_SEPARATOR}%an{FIELD_SEPARATOR}%ae{FIELD_SEPARATOR}%aI{FIELD_SEPARATOR}%s{FIELD_SEPARATOR}%D");
    let log = git(&root, &["log", "--first-parent", "--reverse", "--diff-merges=first-parent", "--date=iso-strict", &format!("--format={format}"), "--name-status", "-M"])?;
    let commits = parse_log(&log)?;
    let name = root.file_name().and_then(|value| value.to_str()).unwrap_or("repository").to_owned();
    Ok(RepositoryAnalysis {
        name,
        root: root.to_string_lossy().into_owned(),
        branch,
        commits,
        analyzed_at: chrono::Utc::now().to_rfc3339(),
    })
}

fn valid_commit_id(value: &str) -> bool {
    matches!(value.len(), 40 | 64)
        && value.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn valid_repo_path(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 4_096
        && !value.chars().any(|character| character == '\0' || character.is_control())
        && !Path::new(value).is_absolute()
        && Path::new(value).components().all(|component| matches!(component, std::path::Component::Normal(_)))
}

fn load_file_diff(
    repo: &Path,
    commit: &str,
    path: &str,
    previous_path: Option<&str>,
    base: Option<&str>,
) -> Result<FileDiff, String> {
    if !valid_commit_id(commit) || base.is_some_and(|value| !valid_commit_id(value)) {
        return Err("The requested commit is not valid.".into());
    }
    if !valid_repo_path(path) || previous_path.is_some_and(|value| !valid_repo_path(value)) {
        return Err("The requested file path is not valid.".into());
    }

    let commit_object = format!("{commit}^{{commit}}");
    git(repo, &["cat-file", "-e", &commit_object])
        .map_err(|_| "That commit does not exist in this repository.".to_string())?;

    let mut arguments = if let Some(base) = base {
        if base == commit {
            return Err("Choose two different commits to compare.".into());
        }
        let base_object = format!("{base}^{{commit}}");
        git(repo, &["cat-file", "-e", &base_object])
            .map_err(|_| "The comparison base does not exist in this repository.".to_string())?;
        git(repo, &["merge-base", "--is-ancestor", base, commit])
            .map_err(|_| "The comparison points are not on the same line of history.".to_string())?;
        vec!["diff".to_owned(), "--find-renames".to_owned(), "--unified=4".to_owned(),
            "--no-ext-diff".to_owned(), "--no-color".to_owned(), base.to_owned(), commit.to_owned()]
    } else {
        vec!["show".to_owned(), "--format=".to_owned(), "--find-renames".to_owned(),
            "--unified=4".to_owned(), "--no-ext-diff".to_owned(), "--no-color".to_owned(), commit.to_owned()]
    };
    arguments.push("--".to_owned());
    if let Some(previous_path) = previous_path.filter(|value| *value != path) {
        arguments.push(previous_path.to_owned());
    }
    arguments.push(path.to_owned());
    let references: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let mut patch = git(repo, &references)?;
    let additions = patch.lines().filter(|line| line.starts_with('+') && !line.starts_with("+++")).count();
    let deletions = patch.lines().filter(|line| line.starts_with('-') && !line.starts_with("---")).count();
    let binary = patch.contains("Binary files ") || patch.contains("GIT binary patch");
    const MAX_PATCH_BYTES: usize = 768 * 1_024;
    let truncated = patch.len() > MAX_PATCH_BYTES;
    if truncated {
        let mut boundary = MAX_PATCH_BYTES;
        while !patch.is_char_boundary(boundary) { boundary -= 1; }
        patch.truncate(boundary);
        patch.push_str("\n\n[Diff truncated by Timefold]\n");
    }
    Ok(FileDiff { patch, additions, deletions, binary, truncated })
}

#[tauri::command]
async fn read_file_diff(
    repository: String,
    commit: String,
    path: String,
    previous_path: Option<String>,
    base: Option<String>,
) -> Result<FileDiff, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = repository_root(&repository)?;
        load_file_diff(&root, &commit, &path, previous_path.as_deref(), base.as_deref())
    }).await.map_err(|error| error.to_string())?
}

fn release_launcher_args(repo: &Path, base: &str, head: &str) -> Result<Vec<std::ffi::OsString>, String> {
    if !valid_commit_id(base) || !valid_commit_id(head) || base == head {
        return Err("Choose two different Git commits first.".into());
    }
    git(repo, &["merge-base", "--is-ancestor", base, head])
        .map_err(|_| "Choose a range on the same line of Git history.".to_string())?;
    Ok(vec!["--release-range".into(), repo.as_os_str().to_owned(), base.into(), head.into()])
}

#[tauri::command]
async fn open_stage_release(path: String, base: String, head: String, comparison: serde_json::Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = repository_root(&path)?;
        let mut args = release_launcher_args(&root, &base, &head)?;
        let comparison = comparison.to_string();
        if comparison.len() > 16_384 {
            return Err("The file comparison is too large to hand off.".into());
        }
        args.extend(["--timefold-comparison".into(), comparison.into()]);
        let launcher = std::env::var_os("HOME").map(PathBuf::from)
            .map(|home| home.join("Programs/Stage.AppImage"))
            .filter(|candidate| candidate.is_file())
            .unwrap_or_else(|| PathBuf::from("stage"));
        let mut child = Command::new(launcher).args(args)
            .stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null()).spawn()
            .map_err(|_| "Could not open Stage. Install Stage with Release notes first.".to_string())?;
        std::thread::spawn(move || { let _ = child.wait(); });
        Ok(())
    }).await.map_err(|error| error.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![analyze_repository, open_stage_release, read_file_diff])
        .run(tauri::generate_context!())
        .expect("error while running Timefold");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_repository(name: &str) -> PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "timefold-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos(),
        ));
        std::fs::create_dir(&directory).unwrap();
        git(&directory, &["init"]).unwrap();
        git(&directory, &["config", "user.name", "Timefold test"]).unwrap();
        git(&directory, &["config", "user.email", "test@example.invalid"]).unwrap();
        git(&directory, &["config", "commit.gpgSign", "false"]).unwrap();
        directory
    }

    struct Cleanup(PathBuf);
    impl Drop for Cleanup {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
    }

    #[test]
    fn handoff_rejects_malformed_and_non_ancestor_ids() {
        let cleanup = Cleanup(test_repository("range"));
        let repository = cleanup.0.as_path();
        git(repository, &["commit", "--allow-empty", "-m", "Base"]).unwrap();
        git(repository, &["commit", "--allow-empty", "-m", "Head"]).unwrap();
        let head = git(repository, &["rev-parse", "HEAD"]).unwrap();
        let base = git(repository, &["rev-parse", "HEAD^"]).unwrap();
        let args = release_launcher_args(repository, base.trim(), head.trim()).unwrap();
        assert_eq!(args[0], "--release-range");
        assert_eq!(args[1], repository.as_os_str());
        assert_eq!(args[2], base.trim());
        assert_eq!(args[3], head.trim());
        assert!(release_launcher_args(repository, head.trim(), base.trim()).is_err());
        assert!(release_launcher_args(repository, "--help", head.trim()).is_err());
    }

    #[test]
    fn reads_actual_file_changes_for_a_commit_and_range() {
        let cleanup = Cleanup(test_repository("diff"));
        let repository = cleanup.0.as_path();
        std::fs::write(repository.join("story.txt"), "first line\nold line\n").unwrap();
        git(repository, &["add", "story.txt"]).unwrap();
        git(repository, &["commit", "-m", "Add story"]).unwrap();
        let base = git(repository, &["rev-parse", "HEAD"]).unwrap();
        std::fs::write(repository.join("story.txt"), "first line\nnew line\nextra line\n").unwrap();
        git(repository, &["add", "story.txt"]).unwrap();
        git(repository, &["commit", "-m", "Revise story"]).unwrap();
        let head = git(repository, &["rev-parse", "HEAD"]).unwrap();

        let commit_diff = load_file_diff(repository, head.trim(), "story.txt", None, None).unwrap();
        assert!(commit_diff.patch.contains("-old line"));
        assert!(commit_diff.patch.contains("+new line"));
        assert_eq!((commit_diff.additions, commit_diff.deletions), (2, 1));

        let range_diff = load_file_diff(repository, head.trim(), "story.txt", None, Some(base.trim())).unwrap();
        assert_eq!(range_diff.patch, commit_diff.patch);
        assert!(load_file_diff(repository, head.trim(), "../secret", None, None).is_err());
    }

    #[test]
    fn parses_rename_records() {
        let change = parse_change("R098\told/path.ts\tnew/path.ts").unwrap();
        assert!(matches!(change.kind, ChangeKind::Renamed));
        assert_eq!(change.previous_path.as_deref(), Some("old/path.ts"));
        assert_eq!(change.path, "new/path.ts");
    }

    #[test]
    fn treats_a_copy_as_a_new_file() {
        let change = parse_change("C100\tsource.ts\tcopy.ts").unwrap();
        assert!(matches!(change.kind, ChangeKind::Added));
        assert_eq!(change.path, "copy.ts");
        assert!(change.previous_path.is_none());
    }

    #[test]
    fn parses_a_commit_and_its_files() {
        let source = "\u{1e}abcdef\u{1f}abcdef\u{1f}\u{1f}Ada\u{1f}ada@example.dev\u{1f}2026-01-01T12:00:00Z\u{1f}Initial commit\u{1f}HEAD -> main\n\nA\tsrc/main.ts\nM\tREADME.md\n";
        let commits = parse_log(source).unwrap();
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].changes.len(), 2);
        assert_eq!(commits[0].subject, "Initial commit");
    }
}
