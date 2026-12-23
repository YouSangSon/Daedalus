//! 마이그레이션 기준으로 쓸 Git 커밋과 그때의 파일 내용(DESIGN 26.4).
//! 정해진 경로의 git만, 셸 없이 인자 배열로, 읽기 명령(`rev-parse`, `log`, `cat-file`)만 부른다.

use crate::workspace::{open_root, resolve, WorkspaceState};
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use tauri::State;

/// Finder에서 띄운 앱은 셸의 PATH를 받지 않는다. `/usr/bin/git`은 명령줄 도구가 없으면 설치 창을 띄우는 껍데기라 넣지 않는다.
#[cfg(not(windows))]
const GIT_PATHS: [&str; 4] = [
    "/opt/homebrew/bin/git",
    "/usr/local/bin/git",
    "/Library/Developer/CommandLineTools/usr/bin/git",
    "/Applications/Xcode.app/Contents/Developer/usr/bin/git",
];

/// SQL 가져오기(dialogs.rs `read_import`)와 같은 상한.
const MAX_FILE_BYTES: usize = 10 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Commit {
    pub hash: String,
    /// ISO 8601 커밋 시각
    pub date: String,
    pub subject: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum GitLog {
    Ok { commits: Vec<Commit> },
    NotRepo,
    NoGit,
}

#[cfg(not(windows))]
fn git_paths() -> Vec<PathBuf> {
    GIT_PATHS.iter().map(PathBuf::from).collect()
}
/// Git for Windows의 기본 설치 위치(전체 사용자, 현재 사용자). PATH는 작업 폴더의 git.exe를 부를 수 있어 쓰지 않는다.
#[cfg(windows)]
fn git_paths() -> Vec<PathBuf> {
    [("ProgramFiles", r"Git\cmd\git.exe"), ("LOCALAPPDATA", r"Programs\Git\cmd\git.exe")]
        .iter()
        .filter_map(|(var, rest)| Some(PathBuf::from(std::env::var_os(var)?).join(rest)))
        .collect()
}

fn find_git() -> Option<PathBuf> {
    git_paths().into_iter().find(|p| p.is_file())
}

fn is_commit_hash(s: &str) -> bool {
    matches!(s.len(), 40 | 64) && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// `resolve`를 통과한 `.dbml`만 받는다. 돌려받은 절대 경로는 쓰지 않고, git에는 작업 폴더 기준 경로를 넘긴다.
fn check_dbml(root: &Path, rel: &str) -> Result<(), String> {
    resolve(root, rel)?;
    if rel.ends_with(".dbml") { Ok(()) } else { Err(format!("허용하지 않는 경로입니다: {rel}")) }
}

/// 부분 클론에서 빠진 객체를 읽을 때 네트워크로 받으러 가지 않게 한다.
// shortcut: 큰 저장소에서 git이 오래 걸려도 기다린다, 느리면 프로세스를 끊는 시간 제한을 더한다
fn git(bin: &Path, root: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new(bin);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000); // CREATE_NO_WINDOW: 검은 창이 깜박이지 않게
    cmd.arg("-C")
        .arg(root)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_NO_LAZY_FETCH", "1")
        // GIT_NO_LAZY_FETCH를 모르는 git(2.45 미만)에서도 저장소 설정의 원격 명령이 돌지 않게 한다
        .env("GIT_ALLOW_PROTOCOL", "none")
        .stdin(Stdio::null());
    cmd
}

fn run(bin: &Path, root: &Path, args: &[&str]) -> Result<Output, String> {
    git(bin, root, args).output().map_err(|e| format!("git을 실행하지 못했습니다: {e}"))
}

fn failure(out: &Output) -> String {
    format!("git 오류: {}", String::from_utf8_lossy(&out.stderr).trim())
}

pub fn log_at(root: &Path, rel: &str) -> Result<GitLog, String> {
    check_dbml(root, rel)?;
    let Some(bin) = find_git() else { return Ok(GitLog::NoGit) };
    let bin = bin.as_path();
    // `.git` 폴더 안에서는 성공하면서 false를 출력하므로 출력까지 본다.
    let inside = run(bin, root, &["rev-parse", "--is-inside-work-tree"])?;
    if !inside.status.success() || inside.stdout.trim_ascii() != b"true" {
        return Ok(GitLog::NotRepo);
    }
    // shortcut: 이름을 바꾸기 전의 커밋은 보이지 않는다, 필요해지면 --follow와 커밋별 경로를 더한다
    // --literal-pathspecs: 파일 이름의 `*`, `:(…)`를 패턴으로 풀지 않는다.
    // --ignore-missing HEAD: 커밋이 하나도 없는 저장소에서 오류 대신 빈 목록을 낸다.
    let out = run(
        bin,
        root,
        &["--literal-pathspecs", "log", "-n", "50", "--no-show-signature", "--ignore-missing", "--format=%H%x1f%cI%x1f%s", "HEAD", "--", rel],
    )?;
    if !out.status.success() {
        return Err(failure(&out));
    }
    let commits = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let mut fields = line.splitn(3, '\x1f');
            Some(Commit { hash: fields.next()?.into(), date: fields.next()?.into(), subject: fields.next()?.into() })
        })
        .collect();
    Ok(GitLog::Ok { commits })
}

/// `show` 대신 `cat-file blob`: textconv 같은 변환 없이 저장된 바이트를 그대로 받는다.
pub fn file_at(root: &Path, commit: &str, rel: &str) -> Result<String, String> {
    if !is_commit_hash(commit) {
        return Err(format!("커밋 해시가 아닙니다: {commit}"));
    }
    check_dbml(root, rel)?;
    let bin = &find_git().ok_or("git을 찾지 못했습니다")?;
    // `./`로 시작하면 git이 -C 폴더 기준으로 푼다. 작업 폴더가 저장소의 하위 폴더여도 된다.
    let object = format!("{commit}:./{rel}");
    let mut child = git(bin, root, &["cat-file", "blob", &object])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("git을 실행하지 못했습니다: {e}"))?;
    let mut bytes = Vec::new();
    child.stdout.take().expect("stdout을 파이프로 열었다").take(MAX_FILE_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_FILE_BYTES {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("파일이 너무 큽니다. {}MB까지 읽을 수 있습니다", MAX_FILE_BYTES / 1024 / 1024));
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        // git 메시지는 언어 설정을 따라 바뀌므로 문구 대신 커밋이 있는지로 가른다.
        let commit_exists = run(bin, root, &["cat-file", "-e", &format!("{commit}^{{commit}}")])?.status.success();
        return Err(if commit_exists { "그 커밋에는 이 파일이 없습니다".into() } else { failure(&out) });
    }
    let text = String::from_utf8(bytes).map_err(|_| "UTF-8 텍스트 파일이 아닙니다".to_string())?;
    Ok(text.strip_prefix('\u{feff}').map(str::to_owned).unwrap_or(text))
}

// 읽기만 하므로 workspace.rs의 읽기 명령처럼 잠금을 쥐지 않는다. git이 오래 걸려도 저장이 밀리지 않는다.

#[tauri::command]
pub async fn git_log(state: State<'_, WorkspaceState>, path: String) -> Result<GitLog, String> {
    let root = open_root(&state)?.clone().ok_or("작업 폴더가 열려 있지 않습니다")?;
    log_at(&root, &path)
}

#[tauri::command]
pub async fn git_file(state: State<'_, WorkspaceState>, commit: String, path: String) -> Result<String, String> {
    let root = open_root(&state)?.clone().ok_or("작업 폴더가 열려 있지 않습니다")?;
    file_at(&root, &commit, &path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_full_hex_hashes_are_commits() {
        assert!(is_commit_hash(&"a".repeat(40)));
        assert!(is_commit_hash(&"0123456789abcdefABCDEF".repeat(3)[..64]));
        for bad in ["", "HEAD", "--foo", "abc1234", &"a".repeat(39), &"a".repeat(41), &"g".repeat(40), &format!("--{}", "a".repeat(38))] {
            assert!(!is_commit_hash(bad), "거부해야 함: {bad:?}");
        }
        let root = Path::new("/ws");
        assert_eq!(file_at(root, "HEAD", "a.dbml").unwrap_err(), "커밋 해시가 아닙니다: HEAD");
    }

    #[cfg(not(windows))]
    #[test]
    fn git_is_never_the_usr_bin_shim() {
        assert!(!GIT_PATHS.contains(&"/usr/bin/git"));
        if let Some(found) = find_git() {
            assert_ne!(found, Path::new("/usr/bin/git"));
            assert!(git_paths().contains(&found));
        }
    }

    #[test]
    fn only_dbml_paths_reach_git() {
        let root = Path::new("/ws");
        for bad in ["a.excalidraw", "a.dbml.layout.json", "../a.dbml", "/etc/a.dbml", "./a.dbml"] {
            assert!(log_at(root, bad).is_err(), "거부해야 함: {bad}");
            assert!(file_at(root, &"a".repeat(40), bad).is_err(), "거부해야 함: {bad}");
        }
    }

    /// 테스트가 끝나면(실패해도) 스스로 지워지는 임시 폴더.
    struct TempDir(PathBuf);
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    fn temp_dir(tag: &str) -> TempDir {
        let dir = std::env::temp_dir().join(format!("daedalus-git-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        TempDir(dir)
    }

    #[test]
    fn log_and_file_against_a_real_repository() {
        let Some(bin) = find_git() else {
            eprintln!("정해진 경로에 git이 없어 건너뜁니다");
            return;
        };
        let repo = temp_dir("repo");
        // 작업 폴더가 저장소의 하위 폴더인 경우를 함께 본다.
        let ws = repo.0.join("ws");
        let rel = "sub/주문.dbml";
        std::fs::create_dir_all(ws.join("sub")).unwrap();
        let sh = |args: &[&str], date: &str| {
            let out = Command::new(&bin)
                .arg("-C")
                .arg(&repo.0)
                .args(["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"])
                .args(args)
                .env("GIT_AUTHOR_DATE", date)
                .env("GIT_COMMITTER_DATE", date)
                .output()
                .unwrap();
            assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
        };
        sh(&["init", "-q"], "");
        assert_eq!(log_at(&ws, rel).unwrap(), GitLog::Ok { commits: vec![] }, "커밋이 없는 저장소");

        std::fs::write(ws.join(rel), "\u{feff}Table a {}").unwrap();
        sh(&["add", "-A"], "");
        sh(&["commit", "-q", "--no-verify", "-m", "첫 테이블"], "2026-01-02T03:04:05+09:00");
        std::fs::write(ws.join(rel), "Table b {}").unwrap();
        sh(&["commit", "-q", "--no-verify", "-am", "이름 바꿈"], "2026-02-03T04:05:06+09:00");

        let GitLog::Ok { commits } = log_at(&ws, rel).unwrap() else { panic!("저장소여야 함") };
        let summary: Vec<(&str, &str)> = commits.iter().map(|c| (c.date.as_str(), c.subject.as_str())).collect();
        assert_eq!(summary, vec![("2026-02-03T04:05:06+09:00", "이름 바꿈"), ("2026-01-02T03:04:05+09:00", "첫 테이블")]);
        assert!(commits.iter().all(|c| is_commit_hash(&c.hash)));

        let old = &commits[1].hash;
        assert_eq!(file_at(&ws, old, rel).unwrap(), "Table a {}", "옛 내용, BOM은 뗀다");
        assert_eq!(file_at(&ws, &commits[0].hash, rel).unwrap(), "Table b {}");
        assert_eq!(file_at(&ws, old, "sub/none.dbml").unwrap_err(), "그 커밋에는 이 파일이 없습니다");
        assert_ne!(file_at(&ws, &"0".repeat(40), rel).unwrap_err(), "그 커밋에는 이 파일이 없습니다", "없는 커밋은 git 오류");

        let outside = temp_dir("norepo");
        assert_eq!(log_at(&outside.0, rel).unwrap(), GitLog::NotRepo);
        assert_eq!(log_at(&repo.0.join(".git"), "x.dbml").unwrap(), GitLog::NotRepo, ".git 폴더 안");
    }
}
