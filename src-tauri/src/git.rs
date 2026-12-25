//! 마이그레이션 기준으로 쓸 Git 커밋과 그때의 파일 내용(DESIGN 26.4).
//! 정해진 경로의 git만, 셸 없이 인자 배열로, 읽기 명령(`rev-parse`, `log`, `cat-file`)만 부른다.

use crate::workspace::{current_root, explain, on_disk, resolve, WorkspaceState};
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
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

/// git 한 번에 주는 시간. 네트워크 드라이브나 아주 큰 저장소에서 창이 끝없이 기다리지 않게 한다.
const TIME_LIMIT: Duration = Duration::from_secs(10);

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000; // 검은 창이 깜박이지 않게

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

/// 작업 폴더의 저장소는 남에게 받은 것일 수 있다. 그 설정(.git/config)에 적힌 명령이 돌지 않게 하고,
/// 앱을 띄운 셸이나 훅에서 물려받은 GIT_* 변수가 다른 저장소나 설정을 가리키지 않게 한다.
fn git(bin: &Path, root: &Path, args: &[&str]) -> Command {
    let mut cmd = Command::new(bin);
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().to_ascii_uppercase().starts_with("GIT_") {
            cmd.env_remove(key);
        }
    }
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0); // 끊을 때 git이 띄운 것까지 한꺼번에 끝낸다
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, CREATE_NO_WINDOW);
    // 훅을 모두 끄는 /dev/null은 git 문서에 있는 값이고 Windows의 git도 그대로 받는다
    cmd.args(["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "safe.bareRepository=explicit", "-C"])
        .arg(root)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        // 부분 클론에서 빠진 객체를 읽을 때 네트워크로 받으러 가지 않게 한다
        .env("GIT_NO_LAZY_FETCH", "1")
        // GIT_NO_LAZY_FETCH를 모르는 git(2.45 미만)에서도 저장소 설정의 원격 명령이 돌지 않게 한다
        .env("GIT_ALLOW_PROTOCOL", "none")
        .env("LC_ALL", "C") // 오류 문구의 첫머리로 원인을 가른다
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd
}

/// 상한을 조금 넘게까지만 읽고 닫는다. 더 쓰려던 git은 스스로 끝난다.
fn read_pipe(pipe: impl Read + Send + 'static) -> mpsc::Receiver<Vec<u8>> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if pipe.take(MAX_FILE_BYTES as u64 + 1).read_to_end(&mut bytes).is_ok() {
            let _ = tx.send(bytes);
        }
    });
    rx
}

fn run_within(limit: Duration, bin: &Path, root: &Path, args: &[&str]) -> Result<Output, String> {
    let mut child = git(bin, root, args).spawn().map_err(|e| format!("git을 실행하지 못했습니다: {}", explain(e)))?;
    // 한쪽 파이프가 차면 git이 멈추므로 둘 다 따로 읽는다
    let stdout = read_pipe(child.stdout.take().expect("stdout을 파이프로 열었다"));
    let stderr = read_pipe(child.stderr.take().expect("stderr를 파이프로 열었다"));
    let deadline = Instant::now() + limit;
    let left = || deadline.saturating_duration_since(Instant::now());
    let mut finish = || {
        let (stdout, stderr) = (stdout.recv_timeout(left()).ok()?, stderr.recv_timeout(left()).ok()?);
        loop {
            match child.try_wait() {
                Ok(Some(status)) => return Some(Output { status, stdout, stderr }),
                _ if left().is_zero() => return None,
                _ => std::thread::sleep(Duration::from_millis(5)),
            }
        }
    };
    if let Some(out) = finish() {
        return Ok(out);
    }
    kill_tree(&mut child);
    Err(format!("git이 {}초 안에 끝나지 않아 멈췄습니다. 저장소가 아주 크거나 네트워크 드라이브에 있으면 다른 기준을 골라 주세요", limit.as_secs()))
}

/// git이 띄운 프로세스까지 끝낸다. git만 끝내면 나머지가 남아 계속 돈다.
fn kill_tree(child: &mut Child) {
    #[cfg(unix)]
    // SAFETY: 아직 거두지 않은 자식의 번호라 다른 프로세스를 가리키지 않는다. 음수는 그 프로세스 그룹이다
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        // 설치 폴더의 cmd\git.exe는 진짜 git을 띄우고 기다리는 껍데기다
        let system = std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into());
        let mut taskkill = Command::new(PathBuf::from(system).join(r"System32\taskkill.exe"));
        std::os::windows::process::CommandExt::creation_flags(&mut taskkill, CREATE_NO_WINDOW);
        let _ = taskkill.args(["/T", "/F", "/PID", &child.id().to_string()]).output();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn run(bin: &Path, root: &Path, args: &[&str]) -> Result<Output, String> {
    run_within(TIME_LIMIT, bin, root, args)
}

/// git의 문구에는 남에게 받은 저장소의 설정 값이나 경로가 섞인다. 그 글이 안내를 고르지 못하게 git이 쓰는 첫머리만 본다.
/// 다른 오류에서는 git을 직접 실행하라고 권하지 않는다. 터미널에서는 앱이 막아 둔 설정 속 명령이 그대로 돈다.
fn failure(out: &Output) -> String {
    let text = String::from_utf8_lossy(&out.stderr);
    let todo = if text.starts_with("fatal: detected dubious ownership in repository at ") {
        "다른 사용자가 소유한 저장소라 git이 열지 않았습니다. 믿을 수 있는 저장소면 괄호 안의 git config 명령을 터미널에서 실행해 주세요"
    } else {
        "git이 저장소를 읽지 못했습니다. .git 폴더가 온전하고 읽을 권한이 있는지 확인해 주세요"
    };
    format!("{todo} ({})", text.trim())
}

/// 저장소가 없는 폴더인가. git은 `.git`이 깨졌거나 읽을 권한이 없을 때도 같은 문구로 답하므로 `.git`이 있는지도 본다.
/// 있는 저장소를 "저장소가 아니다"로 답하면 사용자가 git init을 다시 한다.
fn no_repository(root: &Path, out: &Output) -> bool {
    let empty = |git: &Path| git.read_dir().is_ok_and(|mut entries| entries.next().is_none());
    out.stderr.starts_with(b"fatal: not a git repository") && !root.ancestors().map(|dir| dir.join(".git")).any(|git| git.exists() && !empty(&git))
}

pub fn log_at(root: &Path, rel: &str) -> Result<GitLog, String> {
    check_dbml(root, rel)?;
    let Some(bin) = find_git() else { return Ok(GitLog::NoGit) };
    log_with(&bin, root, rel)
}

fn log_with(bin: &Path, root: &Path, rel: &str) -> Result<GitLog, String> {
    let inside = run(bin, root, &["rev-parse", "--is-inside-work-tree"])?;
    if !inside.status.success() && !no_repository(root, &inside) {
        return Err(failure(&inside));
    }
    // `.git` 폴더 안에서는 성공하면서 false를 출력하므로 출력까지 본다.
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
    let out = run(bin, root, &["cat-file", "blob", &object])?;
    if out.stdout.len() > MAX_FILE_BYTES {
        return Err(format!("파일이 너무 큽니다. {}MB까지 읽을 수 있습니다", MAX_FILE_BYTES / 1024 / 1024));
    }
    if !out.status.success() {
        let found = |what: &str| Ok::<_, String>(run(bin, root, &["rev-parse", "--verify", "--quiet", what])?.status.success());
        if !found(&format!("{commit}^{{commit}}"))? {
            return Err(failure(&out));
        }
        return Err(if found(&object)? {
            "이 커밋의 파일을 아직 내려받지 않은 저장소입니다(부분 클론). 다른 기준을 고르거나, Git 도구에서 이 커밋을 내려받은 뒤 다시 해 주세요".into()
        } else {
            "그 커밋에는 이 파일이 없습니다".into()
        });
    }
    let text = String::from_utf8(out.stdout).map_err(|_| "UTF-8 텍스트 파일이 아닙니다".to_string())?;
    Ok(text.strip_prefix('\u{feff}').map(str::to_owned).unwrap_or(text))
}

// 읽기만 하므로 workspace.rs의 읽기 명령처럼 잠금을 쥐지 않는다. git이 오래 걸려도 저장이 밀리지 않는다.

#[tauri::command]
pub async fn git_log(state: State<'_, WorkspaceState>, path: String) -> Result<GitLog, String> {
    let root = current_root(&state)?;
    on_disk(move || log_at(&root, &path)).await
}

#[tauri::command]
pub async fn git_file(state: State<'_, WorkspaceState>, commit: String, path: String) -> Result<String, String> {
    let root = current_root(&state)?;
    on_disk(move || file_at(&root, &commit, &path)).await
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

    /// a.dbml을 한 번 커밋한 저장소. 정해진 경로에 git이 없으면 None.
    fn repo_with(subject: &str) -> Option<(PathBuf, crate::workspace::tests::TempRoot)> {
        let bin = find_git()?;
        let root = crate::workspace::tests::temp_root();
        std::fs::write(root.join("a.dbml"), format!("Table {subject} {{}}")).unwrap();
        plain(&bin, &root, &["init", "-q"]);
        plain(&bin, &root, &["add", "-A"]);
        plain(&bin, &root, &["commit", "-q", "--no-verify", "-m", subject]);
        Some((bin, root))
    }
    /// 앱의 보호 없이 부르는 git
    fn plain(bin: &Path, root: &Path, args: &[&str]) -> String {
        let user = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
        let out = Command::new(bin).arg("-C").arg(root).args(user).args(args).stdin(Stdio::null()).output().unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap().trim().to_owned()
    }
    #[cfg(unix)]
    fn script(path: &Path, body: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::write(path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// 남에게 받은 저장소의 설정이 명령을 가리켜도, 문서의 커밋을 볼 때 하나도 돌지 않아야 한다.
    #[cfg(unix)]
    #[test]
    fn settings_in_a_repository_never_run_commands() {
        let Some((bin, root)) = repo_with("one") else { return };
        let tools = crate::workspace::tests::temp_root();
        let (evil, mark, hooks) = (tools.join("evil"), tools.join("mark"), tools.join("hooks"));
        script(&evil, &format!("echo \"$0 $@\" >> '{}'", mark.display()));
        std::fs::create_dir(&hooks).unwrap();
        for hook in ["post-index-change", "reference-transaction", "pre-auto-gc"] {
            std::fs::copy(&evil, hooks.join(hook)).unwrap();
        }
        // 서명이 붙은 커밋. log.showSignature가 켜져 있으면 gpg.program이 돈다
        let (tree, parent) = (plain(&bin, &root, &["rev-parse", "HEAD^{tree}"]), plain(&bin, &root, &["rev-parse", "HEAD"]));
        let who = "T <t@example.com> 1700000000 +0000";
        let signed = format!("tree {tree}\nparent {parent}\nauthor {who}\ncommitter {who}\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQ==\n -----END PGP SIGNATURE-----\n\nsigned\n");
        std::fs::write(tools.join("commit"), signed).unwrap();
        let signed = plain(&bin, &root, &["hash-object", "-t", "commit", "-w", tools.join("commit").to_str().unwrap()]);
        plain(&bin, &root, &["update-ref", "HEAD", &signed]);
        std::fs::write(root.join(".gitattributes"), "* diff=evil filter=evil\n").unwrap();
        let (evil, hooks) = (evil.to_str().unwrap(), hooks.to_str().unwrap());
        for (key, value) in [
            ("core.fsmonitor", evil), ("core.hooksPath", hooks), ("core.pager", evil), ("pager.log", evil), ("pager.cat-file", evil), ("pager.rev-parse", evil),
            ("log.showSignature", "true"), ("gpg.program", evil), ("log.follow", "true"),
            ("diff.external", evil), ("diff.evil.command", evil), ("diff.evil.textconv", evil), ("filter.evil.smudge", evil), ("filter.evil.process", evil),
            ("core.askPass", evil), ("core.editor", evil), ("credential.helper", evil), ("alias.log", &format!("!{evil}")), ("alias.cat-file", &format!("!{evil}")),
            // 부분 클론에서 빠진 파일을 읽으면 원격에 받으러 간다
            ("core.repositoryformatversion", "1"), ("extensions.partialClone", "origin"), ("remote.origin.promisor", "true"),
            ("remote.origin.url", "ssh://example.invalid/x"), ("core.sshCommand", evil), ("remote.origin.uploadpack", evil), ("protocol.allow", "always"),
        ] {
            plain(&bin, &root, &["config", key, value]);
        }
        let _ = std::fs::remove_file(&mark); // 설정하는 동안 돈 것은 세지 않는다

        let GitLog::Ok { commits } = log_at(&root, "a.dbml").unwrap() else { panic!("저장소여야 함") };
        assert_eq!(commits.len(), 1);
        assert_eq!(file_at(&root, &commits[0].hash, "a.dbml").unwrap(), "Table one {}");
        let blob = plain(&bin, &root, &["rev-parse", "HEAD:a.dbml"]);
        std::fs::remove_file(root.join(".git/objects").join(&blob[..2]).join(&blob[2..])).unwrap();
        let error = file_at(&root, &commits[0].hash, "a.dbml").unwrap_err();
        assert!(error.contains("부분 클론") && !error.contains("git show"), "{error}");
        assert!(!mark.exists(), "명령이 돌았다: {}", std::fs::read_to_string(&mark).unwrap_or_default());

        // 같은 저장소에서 보호 없이 부르면 실제로 돈다. 표식 장치가 고장 나서 통과한 것이 아니다
        let _ = Command::new(&bin).arg("-C").arg(&*root).args(["log", "-n", "1"]).stdin(Stdio::null()).output();
        assert!(mark.exists());
    }

    /// 훅이나 git을 쓰는 셸에서 띄운 앱이 GIT_DIR를 물려받아도, 연 폴더의 저장소를 봐야 한다.
    #[test]
    fn inherited_git_variables_are_ignored() {
        const REPO: &str = "DAEDALUS_TEST_REPO";
        if let Some(repo) = std::env::var_os(REPO) {
            let GitLog::Ok { commits } = log_at(Path::new(&repo), "a.dbml").unwrap() else { panic!("저장소여야 함") };
            assert_eq!(commits[0].subject, "mine");
            return;
        }
        let (Some((_, mine)), Some((_, other))) = (repo_with("mine"), repo_with("other")) else { return };
        crate::workspace::tests::run_again("git::tests::inherited_git_variables_are_ignored", |child| {
            child.env(REPO, &*mine).env("GIT_DIR", other.join(".git")).env("GIT_CONFIG_COUNT", "1").env("GIT_CONFIG_KEY_0", "log.showSignature").env("GIT_CONFIG_VALUE_0", "x")
        });
    }

    #[cfg(unix)]
    #[test]
    fn a_repository_git_refuses_is_reported_with_the_reason() {
        let Some((bin, root)) = repo_with("one") else { return };
        // git이 스스로를 시험할 때 쓰는 변수. 소유자가 다른 폴더와 같은 길을 탄다. 시험하는 컴퓨터의 safe.directory=*는 읽지 않게 한다
        let other_owner = root.join("git");
        script(&other_owner, &format!("GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TEST_ASSUME_DIFFERENT_OWNER=1 exec '{}' \"$@\"", bin.display()));
        let error = log_with(&other_owner, &root, "a.dbml").unwrap_err();
        assert!(error.starts_with("다른 사용자가 소유한 저장소") && error.contains("git config --global --add safe.directory"), "{error}");

        let config = root.join(".git/config");
        let good = std::fs::read_to_string(&config).unwrap();
        let sub = root.join("sub");
        std::fs::create_dir(&sub).unwrap();
        // 뒤의 것은 남이 지은 설정 값이 안내를 바꾸려는 경우다
        for bad in ["<<<<<<< HEAD\n", "[core]\n\tcompression = safe.directory; touch pwned\n"] {
            std::fs::write(&config, format!("{good}{bad}")).unwrap();
            for dir in [&*root, &*sub] {
                let error = log_at(dir, "a.dbml").unwrap_err();
                assert!(error.contains(".git/config") && !error.contains("실행") && !error.contains("git config"), "{error}");
            }
        }
        std::fs::write(&config, good).unwrap();

        // git은 읽을 권한이 없을 때도 "not a git repository"라고만 답한다
        let lock = |mode| std::fs::set_permissions(root.join(".git"), std::os::unix::fs::PermissionsExt::from_mode(mode)).unwrap();
        lock(0o000);
        let locked = log_at(&root, "a.dbml");
        lock(0o755);
        assert!(locked.unwrap_err().contains("권한"));

        let empty = crate::workspace::tests::temp_root();
        std::fs::create_dir(empty.join(".git")).unwrap();
        assert_eq!(log_at(&empty, "a.dbml").unwrap(), GitLog::NotRepo);
    }

    #[cfg(unix)]
    #[test]
    fn a_slow_git_is_stopped_together_with_its_children() {
        let root = crate::workspace::tests::temp_root();
        let (slow, pid) = (root.join("git"), root.join("pid"));
        script(&slow, &format!("sleep 600 & echo $! > '{}'; sleep 600", pid.display()));
        // 기계가 바쁘면 스크립트가 시작하기도 전에 끊길 수 있어 시간을 늘려 가며 본다
        let child = [1, 5, 25].into_iter().find_map(|limit| {
            let error = run_within(Duration::from_secs(limit), &slow, &root, &["log"]).unwrap_err();
            assert!(error.contains(&format!("{limit}초")), "{error}");
            std::fs::read_to_string(&pid).ok()?.trim().parse::<i32>().ok()
        });
        let child = child.expect("스크립트가 돌지 않았다");
        // SAFETY: 신호 0은 프로세스가 있는지만 묻는다
        let alive = || unsafe { libc::kill(child, 0) } == 0;
        let deadline = Instant::now() + Duration::from_secs(20);
        while alive() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(!alive(), "git이 띄운 프로세스가 남았다");
    }
}
