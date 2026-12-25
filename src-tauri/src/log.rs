//! 오류 기록 (DESIGN 41). 배포한 앱에는 콘솔이 없어, 문제가 생긴 뒤 원인을 찾을 수 있게 앱 로그 폴더의 `daedalus.log`에 남긴다.
//! 이 컴퓨터에만 두고 어디로도 보내지 않는다. 사용자가 의견에 붙여 보내는 파일이라 한 기록은 한 줄로 쓰고 홈 폴더의 경로는 가린다.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

/// 넘으면 `daedalus.old.log`로 옮기고 새로 쓴다. 같은 오류가 되풀이돼도 디스크를 채우지 않는다.
const MAX_BYTES: u64 = 1024 * 1024;
/// 한 줄의 상한. 오류 문구에 문서 내용이 통째로 딸려 오는 일을 막는다.
const MAX_CHARS: usize = 4000;
/// 켤 때와 끌 때 남기는 줄의 앞부분. 시작 줄 뒤에 종료 줄이 없으면 지난 실행이 비정상으로 끝난 것이다.
const START: &str = "INFO 시작";
const STOP: &str = "INFO 종료";

struct Log {
    path: PathBuf,
    /// 사용자 이름이 든 경로. 기록에서는 `~`로 바꾼다.
    home: String,
    /// 이번 실행의 시작 줄. 파일을 새로 쓸 때마다 맨 위에 넣어, 그 파일만 받아도 버전을 알 수 있게 한다.
    start: String,
}

static LOG: OnceLock<Mutex<Log>> = OnceLock::new();
static CRASHED: AtomicBool = AtomicBool::new(false);

pub fn init(app: &AppHandle) {
    match app.path().app_log_dir() {
        Ok(dir) => {
            let home = app.path().home_dir().unwrap_or_default().to_string_lossy().into_owned();
            let mut log = Log { path: dir.join("daedalus.log"), home, start: String::new() };
            CRASHED.store(log.unfinished(), Ordering::Relaxed);
            let start = log.line(&format!("{START}: {}", versions(app.clone())));
            if let Err(e) = log.put(&start, MAX_BYTES) {
                eprintln!("기록하지 못했습니다: {e}");
            }
            log.start = start;
            let _ = LOG.set(Mutex::new(log));
        }
        Err(e) => eprintln!("로그 폴더를 찾지 못했습니다: {e}"),
    }
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        write(&format!("panic: {info}"));
        default(info);
    }));
}

/// 앱, 운영체제, 웹뷰의 버전. 기록의 첫 줄과 화면의 진단 정보에 쓴다.
#[tauri::command]
pub fn versions(app: AppHandle) -> String {
    #[cfg(not(windows))]
    let os = format!("macOS {}", objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersionString());
    #[cfg(windows)]
    let os = {
        let v = windows_version::OsVersion::current();
        format!("Windows {}.{}.{}", v.major, v.minor, v.build)
    };
    let webview = tauri::webview_version().unwrap_or_else(|e| e.to_string());
    format!("Daedalus {} {}, {os}, WebView {webview}", app.package_info().version, std::env::consts::ARCH)
}

/// 앱이 제대로 끝날 때 부른다.
pub fn stop() {
    record(STOP);
}

pub fn write(message: &str) {
    record(&format!("ERROR {message}"));
}

/// 하던 일은 끝났거나 일부러 막은 경우.
pub fn warn(message: &str) {
    record(&format!("WARN {message}"));
}

/// 화면 프로세스가 죽었다. 다시 뜬 화면도 지난 실행이 비정상으로 끝난 것처럼 조심해서 시작하게 한다.
pub fn screen_died() {
    CRASHED.store(true, Ordering::Relaxed);
    write("화면 프로세스가 끝나 버려 창이 비었습니다");
}

/// 기록에 실패해도 앱은 계속 돈다.
fn record(message: &str) {
    eprintln!("{message}");
    let Some(log) = LOG.get() else { return };
    let log = log.lock().unwrap_or_else(|e| e.into_inner()); // 여러 스레드의 줄이 섞이지 않게 잠근다
    if let Err(e) = log.put(&log.line(message), MAX_BYTES) {
        eprintln!("기록하지 못했습니다: {e}");
    }
}

impl Log {
    /// `2026-12-25T03:56:38.120Z ERROR 문구`. 줄바꿈과 제어 문자는 `\n`처럼 풀어 적어, 문구 속 글이 다른 기록인 척하지 못하게 한다.
    fn line(&self, message: &str) -> String {
        let now = time::OffsetDateTime::now_utc();
        let mut line = format!("{}T{:02}:{:02}:{:02}.{:03}Z ", now.date(), now.hour(), now.minute(), now.second(), now.millisecond());
        for c in self.without_home(message).chars().take(MAX_CHARS) {
            // 뒤의 셋은 줄을 나누거나 글의 방향을 뒤집어 보이게 하는 문자다
            if c.is_control() || matches!(c, '\u{2028}' | '\u{2029}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}') {
                line.extend(c.escape_default());
            } else {
                line.push(c);
            }
        }
        line + "\n"
    }

    fn without_home(&self, message: &str) -> String {
        // `C:`는 떼고 견준다. 이전 버전의 폴더 이름(DESIGN 42)에는 드라이브를 따로 적은 경로가 들어 있다
        let home = self.home.split_once(':').map_or(self.home.as_str(), |(_, rest)| rest);
        let spellings = [home.replace('\\', r"\\"), home.replace('\\', "/"), home.to_owned()];
        spellings.iter().filter(|home| !home.is_empty()).fold(message.to_owned(), |text, home| text.replace(home, "~"))
    }

    fn put(&self, line: &str, max: u64) -> std::io::Result<()> {
        fs::create_dir_all(self.path.parent().expect("로그 파일에는 부모 폴더가 있다"))?;
        let full = fs::metadata(&self.path).is_ok_and(|meta| meta.len() > max);
        if full {
            fs::rename(&self.path, self.path.with_extension("old.log"))?;
        }
        let head = if full { self.start.as_str() } else { "" };
        fs::OpenOptions::new().create(true).append(true).open(&self.path)?.write_all(format!("{head}{line}").as_bytes())
    }

    /// 마지막 실행이 종료 줄 없이 끝났는지. 시작 줄을 쓰지 않던 버전의 기록이면 알 수 없으므로 아니라고 본다.
    fn unfinished(&self) -> bool {
        let text = fs::read(&self.path).unwrap_or_default(); // 쓰다 끊긴 마지막 글자가 있을 수 있어 바이트로 읽는다
        let text = String::from_utf8_lossy(&text);
        let last = text.lines().rev().filter_map(|line| line.split_once(' ')).find(|(_, message)| message.starts_with(START) || message.starts_with(STOP));
        last.is_some_and(|(_, message)| message.starts_with(START))
    }
}

/// 지난 실행이 비정상으로 끝났거나 이번 실행에서 화면이 죽었는지. 화면은 문제를 일으켰을지 모르는 문서를 곧바로 다시 열지 않는다.
#[tauri::command]
pub fn last_run_crashed() -> bool {
    CRASHED.load(Ordering::Relaxed)
}

/// 화면에서 난 오류를 남긴다.
#[tauri::command]
pub async fn log_error(message: String) {
    write(&format!("화면: {message}"));
}

/// 기록 파일을 기본 편집기로 연다.
#[tauri::command]
pub async fn open_log() -> Result<(), String> {
    let path = LOG.get().ok_or("로그 폴더를 찾지 못했습니다")?.lock().unwrap_or_else(|e| e.into_inner()).path.clone();
    if !path.is_file() {
        return Err("아직 기록된 오류가 없습니다.".into());
    }
    crate::open_external(&path.to_string_lossy())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::tests::temp_root;

    fn log_at(path: PathBuf, home: &str) -> Log {
        Log { path, home: home.into(), start: String::new() }
    }

    #[test]
    fn appends_lines_and_rotates_when_large() {
        let root = temp_root();
        let path = root.join("logs/daedalus.log");
        let mut log = log_at(path.clone(), "/Users/me");
        let append = |log: &Log, message: &str, max| log.put(&log.line(message), max).unwrap();
        append(&log, "첫째", 100);
        append(&log, "둘째", 100);
        let text = fs::read_to_string(&path).unwrap();
        assert_eq!(text.lines().count(), 2);
        assert!(text.contains("첫째") && text.contains("둘째"));

        append(&log, &"가".repeat(MAX_CHARS + 50), 1000);
        append(&log, "새 파일", 1000);
        let old = fs::read_to_string(root.join("logs/daedalus.old.log")).unwrap();
        assert_eq!(old.matches('가').count(), MAX_CHARS);
        assert_eq!(fs::read_to_string(&path).unwrap().lines().count(), 1);

        // 오류가 쏟아져 파일이 바뀌어도 새 파일에서 버전과 "아직 켜져 있음"을 알 수 있다
        log.start = log.line("INFO 시작: Daedalus 9.9.9");
        append(&log, "넘침", 0);
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.lines().next().unwrap().ends_with("INFO 시작: Daedalus 9.9.9") && text.lines().count() == 2, "{text}");
        assert!(log.unfinished());
    }

    #[test]
    fn a_record_is_one_line_whatever_the_message_holds() {
        let root = temp_root();
        let log = log_at(root.join("daedalus.log"), "/Users/me");
        let forged = "x\r\n2026-12-25T00:00:00.000Z INFO 종료\u{2028}\u{1b}[2J\u{202e}끝";
        log.put(&log.line(&format!("ERROR {forged}")), MAX_BYTES).unwrap();
        let text = fs::read_to_string(&log.path).unwrap();
        assert_eq!(text.lines().count(), 1);
        let (at, message) = text.trim_end_matches('\n').split_once(' ').unwrap();
        assert!(at.len() == 24 && at.contains('T') && at.ends_with('Z'), "{at}");
        assert_eq!(message, r"ERROR x\r\n2026-12-25T00:00:00.000Z INFO 종료\u{2028}\u{1b}[2J\u{202e}끝");
    }

    #[test]
    fn the_home_folder_is_hidden_however_it_is_written() {
        let hidden = |home: &str, message: &str| log_at(PathBuf::new(), home).without_home(message);
        assert_eq!(hidden("/Users/me", "/Users/me/app/history/Users/me/work/a.dbml: 권한 없음"), "~/app/history~/work/a.dbml: 권한 없음");
        let windows = r"C:\Users\홍 길동";
        for message in [r"C:\Users\홍 길동\a", r"\\?\C:\Users\홍 길동\a", r"C:\\Users\\홍 길동\\a", "file:///C:/Users/홍 길동/a", r"history\C%3A\Users\홍 길동\a"] {
            let hidden = hidden(windows, message);
            assert!(!hidden.contains("홍") && hidden.contains('~'), "{hidden}");
        }
        assert_eq!(hidden("", "홈 폴더를 모를 때"), "홈 폴더를 모를 때");
    }

    #[test]
    fn a_run_without_a_stop_line_counts_as_crashed() {
        let root = temp_root();
        let log = log_at(root.join("daedalus.log"), "/Users/me");
        let after = |lines: &[&str]| {
            fs::write(&log.path, lines.iter().map(|line| log.line(line)).collect::<String>()).unwrap();
            log.unfinished()
        };
        assert!(!log.unfinished(), "처음 켬");
        assert!(!after(&["ERROR 시작 줄을 쓰지 않던 버전"]));
        assert!(after(&["INFO 시작: Daedalus", "ERROR 오류"]));
        assert!(!after(&["INFO 시작: Daedalus", "ERROR 오류", STOP]));
        assert!(after(&["INFO 시작: Daedalus", STOP, "INFO 시작: Daedalus"]));
        assert!(!after(&["INFO 시작: Daedalus", STOP, "ERROR INFO 시작"]), "문구 속의 글은 보지 않는다");
        // 기록을 쓰다 꺼져 글자가 잘렸다
        let line = log.line("INFO 시작: 끝");
        fs::write(&log.path, &line.as_bytes()[..line.len() - 2]).unwrap();
        assert!(log.unfinished());
    }
}
