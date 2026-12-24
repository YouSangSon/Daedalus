//! 오류 기록 (DESIGN 41). 배포한 앱에는 콘솔이 없어, 문제가 생긴 뒤 원인을 찾을 수 있게 앱 로그 폴더의 `daedalus.log`에 남긴다.
//! 이 컴퓨터에만 두고 어디로도 보내지 않는다.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

/// 넘으면 `daedalus.old.log`로 옮기고 새로 쓴다. 같은 오류가 되풀이돼도 디스크를 채우지 않는다.
const MAX_BYTES: u64 = 1024 * 1024;
/// 한 줄의 상한. 오류 문구에 문서 내용이 통째로 딸려 오는 일을 막는다.
const MAX_CHARS: usize = 4000;

static FILE: OnceLock<Mutex<PathBuf>> = OnceLock::new();

pub fn init(app: &AppHandle) {
    match app.path().app_log_dir() {
        Ok(dir) => {
            let _ = FILE.set(Mutex::new(dir.join("daedalus.log")));
        }
        Err(e) => eprintln!("로그 폴더를 찾지 못했습니다: {e}"),
    }
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        write(&format!("panic: {info}"));
        default(info);
    }));
}

/// 기록에 실패해도 앱은 계속 돈다.
pub fn write(message: &str) {
    eprintln!("{message}");
    let Some(file) = FILE.get() else { return };
    let path = file.lock().unwrap_or_else(|e| e.into_inner()); // 여러 스레드의 줄이 섞이지 않게 잠근다
    if let Err(e) = append(&path, message, MAX_BYTES) {
        eprintln!("기록하지 못했습니다: {e}");
    }
}

fn append(path: &Path, message: &str, max: u64) -> std::io::Result<()> {
    fs::create_dir_all(path.parent().expect("로그 파일에는 부모 폴더가 있다"))?;
    if fs::metadata(path).is_ok_and(|meta| meta.len() > max) {
        fs::rename(path, path.with_extension("old.log"))?;
    }
    let short: String = message.chars().take(MAX_CHARS).collect();
    let line = format!("{} {}\n", time::OffsetDateTime::now_utc(), short);
    fs::OpenOptions::new().create(true).append(true).open(path)?.write_all(line.as_bytes())
}

/// 화면에서 난 오류를 남긴다.
#[tauri::command]
pub async fn log_error(message: String) {
    write(&format!("화면: {message}"));
}

/// 기록 파일을 기본 편집기로 연다.
#[tauri::command]
pub async fn open_log() -> Result<(), String> {
    let path = FILE.get().ok_or("로그 폴더를 찾지 못했습니다")?.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if !path.is_file() {
        return Err("아직 기록된 오류가 없습니다.".into());
    }
    crate::open_external(&path.to_string_lossy())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::tests::temp_root;

    #[test]
    fn appends_lines_and_rotates_when_large() {
        let root = temp_root();
        let path = root.join("logs/daedalus.log");
        append(&path, "첫째", 100).unwrap();
        append(&path, "둘째", 100).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        assert_eq!(text.lines().count(), 2);
        assert!(text.contains("첫째") && text.contains("둘째"));

        append(&path, &"가".repeat(MAX_CHARS + 50), 1000).unwrap();
        append(&path, "새 파일", 1000).unwrap();
        let old = fs::read_to_string(root.join("logs/daedalus.old.log")).unwrap();
        assert_eq!(old.matches('가').count(), MAX_CHARS);
        assert_eq!(fs::read_to_string(&path).unwrap().lines().count(), 1);
    }
}
