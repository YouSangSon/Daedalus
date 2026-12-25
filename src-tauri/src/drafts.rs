//! 저장하지 못한 입력의 복구본 (DESIGN 31.2). 앱 데이터 폴더의 `recovery/<문서의 절대 경로>`에 원문 그대로 둔다.
//! 언제 쓰고 지울지는 프런트엔드의 DocController가 정한다. 여기서는 경로를 검사하고 파일만 다룬다.

use crate::workspace::{current_root, explain, rel_text, resolve, write_atomic, WorkspaceState};
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub text: String,
    /// 복구본을 쓴 시각(ms). 디스크의 파일이 더 새것인지 사용자가 견줄 수 있게 한다.
    pub saved_at: u64,
}

/// 앱 데이터 폴더의 `base` 안에서 작업 폴더가 차지하는 자리. 절대 경로를 그대로 옮겨 다른 작업 폴더의 같은 이름과 섞이지 않게 한다.
/// 맨 앞의 `/`나 `C:\`를 그대로 붙이면 `base`가 버려지고 원본 경로가 된다. 드라이브·서버 이름은 폴더 이름으로 쓸 수 있게 인코딩한다.
pub(crate) fn place_of(base: &Path, root: &Path) -> PathBuf {
    let mut dir = base.to_path_buf();
    for c in root.components() {
        match c {
            Component::Prefix(p) => {
                dir.push(percent_encoding::utf8_percent_encode(&p.as_os_str().to_string_lossy().to_uppercase(), percent_encoding::NON_ALPHANUMERIC).to_string())
            }
            Component::Normal(name) => dir.push(name),
            _ => {}
        }
    }
    dir
}

fn draft_path(recovery: &Path, root: &Path, rel: &str) -> Result<PathBuf, String> {
    resolve(&place_of(recovery, root), rel)
}

pub fn save_draft_at(recovery: &Path, root: &Path, rel: &str, text: &str) -> Result<(), String> {
    let path = draft_path(recovery, root, rel)?;
    create_private_dir(path.parent().expect("resolve가 만든 경로에는 부모 폴더가 있다"))?;
    write_atomic(&path, text, || Ok(true)).map(|_| ()).map_err(explain)
}

/// 문서 내용이 그대로 들어가므로 사용자만 열 수 있게 한다. 새로 만드는 폴더에만 적용된다. Windows의 앱 데이터 폴더는 이미 사용자 전용이다.
pub(crate) fn create_private_dir(dir: &Path) -> Result<(), String> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.recursive(true).create(dir).map_err(explain)
}

pub fn read_draft_at(recovery: &Path, root: &Path, rel: &str) -> Result<Option<Draft>, String> {
    let path = draft_path(recovery, root, rel)?;
    let read = || -> io::Result<Draft> {
        let modified = fs::metadata(&path)?.modified()?.duration_since(UNIX_EPOCH).map_err(io::Error::other)?;
        Ok(Draft { text: fs::read_to_string(&path)?, saved_at: modified.as_millis() as u64 })
    };
    match read() {
        Ok(draft) => Ok(Some(draft)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(explain(e)),
    }
}

pub fn clear_draft_at(recovery: &Path, root: &Path, rel: &str) -> Result<(), String> {
    match fs::remove_file(draft_path(recovery, root, rel)?) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(explain(e)),
        _ => Ok(()),
    }
}

/// 작업 폴더 아래 문서의 복구본 경로. 쓰다 만 임시 파일은 이름이 점으로 시작해 resolve가 거른다.
pub fn list_drafts_at(recovery: &Path, root: &Path) -> Result<Vec<String>, String> {
    fn walk(base: &Path, dir: &Path, out: &mut Vec<String>) -> io::Result<()> {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            if entry.file_type()?.is_dir() {
                walk(base, &entry.path(), out)?;
                continue;
            }
            let path = entry.path();
            let rel = rel_text(path.strip_prefix(base).expect("base 아래를 훑는다"));
            if resolve(base, &rel).is_ok() {
                out.push(rel);
            }
        }
        Ok(())
    }
    let base = place_of(recovery, root);
    let mut out = Vec::new();
    match walk(&base, &base, &mut out) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(explain(e)),
        _ => {}
    }
    out.sort();
    Ok(out)
}

fn recovery_dir(app: &AppHandle) -> Result<PathBuf, String> {
    private_dir(app, "recovery")
}

/// 문서 내용이 든 폴더의 자리. Windows의 로밍 폴더에 두면 회사 서버나 다른 PC로 복사될 수 있어 이 컴퓨터에만 있는 폴더를 쓴다.
/// MCP 서버(mcp/server.mjs의 historyDir)도 같은 자리를 쓴다.
pub(crate) fn private_dir(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    Ok(app.path().app_local_data_dir().map_err(|e| e.to_string())?.join(name))
}

/// 0.1.6까지 Windows의 로밍 폴더에 두던 것을 옮긴다. 다른 운영체제에서는 두 자리가 같다.
pub(crate) fn leave_roaming(app: &AppHandle, name: &str) {
    let Ok((from, to)) = app.path().app_data_dir().map_err(|e| e.to_string()).and_then(|old| Ok((old.join(name), private_dir(app, name)?))) else { return };
    if from != to {
        if let Err(e) = move_into(&from, &to) {
            crate::log::write(&format!("{name}을 로밍되지 않는 폴더로 다 옮기지 못했습니다. 다음에 켤 때 다시 합니다: {e}"));
        }
    }
}

/// 이미 있는 것은 덮지 않는다. 회사가 로밍 폴더를 다른 드라이브로 돌려 두면 이름 바꾸기가 되지 않아 복사한다.
fn move_into(from: &Path, to: &Path) -> io::Result<()> {
    if !from.exists() {
        return Ok(());
    }
    if !to.exists() {
        create_private_dir(to.parent().expect("앱 데이터 폴더 안이다")).map_err(io::Error::other)?;
        if fs::rename(from, to).is_ok() {
            return Ok(());
        }
    }
    if from.is_dir() {
        create_private_dir(to).map_err(io::Error::other)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            move_into(&entry.path(), &to.join(entry.file_name()))?;
        }
        return fs::remove_dir(from);
    }
    if !to.exists() {
        write_atomic(to, fs::read(from)?, || Ok(true))?; // 복사하다 꺼져도 반쪽이 남지 않게
    }
    fs::remove_file(from)
}

#[tauri::command]
pub async fn save_draft(app: AppHandle, state: State<'_, WorkspaceState>, path: String, text: String) -> Result<(), String> {
    save_draft_at(&recovery_dir(&app)?, &current_root(&state)?, &path, &text)
}

#[tauri::command]
pub async fn read_draft(app: AppHandle, state: State<'_, WorkspaceState>, path: String) -> Result<Option<Draft>, String> {
    read_draft_at(&recovery_dir(&app)?, &current_root(&state)?, &path)
}

#[tauri::command]
pub async fn clear_draft(app: AppHandle, state: State<'_, WorkspaceState>, path: String) -> Result<(), String> {
    clear_draft_at(&recovery_dir(&app)?, &current_root(&state)?, &path)
}

#[tauri::command]
pub async fn list_drafts(app: AppHandle, state: State<'_, WorkspaceState>) -> Result<Vec<String>, String> {
    list_drafts_at(&recovery_dir(&app)?, &current_root(&state)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::tests::temp_root;

    #[test]
    fn moving_out_of_roaming_merges_and_never_overwrites() {
        let dir = temp_root();
        let (from, to) = (dir.join("old/history"), dir.join("new/history"));
        let write = |base: &Path, rel: &str, text: &str| {
            fs::create_dir_all(base.join(rel).parent().unwrap()).unwrap();
            fs::write(base.join(rel), text).unwrap();
        };
        write(&from, "ws/a.dbml/1/doc.dbml", "a1");
        write(&from, "ws/b.dbml/1/doc.dbml", "옛것");
        write(&to, "ws/b.dbml/1/doc.dbml", "새것"); // MCP 서버가 먼저 썼다
        move_into(&from, &to).unwrap();
        move_into(&from, &to).unwrap(); // 옮길 것이 없어도 된다
        let read = |rel: &str| fs::read_to_string(to.join(rel)).unwrap();
        assert_eq!((read("ws/a.dbml/1/doc.dbml"), read("ws/b.dbml/1/doc.dbml"), from.exists()), ("a1".into(), "새것".into(), false));
    }

    #[test]
    fn draft_round_trip_keeps_the_text_and_stays_private() {
        let tmp = temp_root();
        let (recovery, root) = (tmp.join("recovery"), Path::new("/ws/한글 폴더"));
        assert_eq!(read_draft_at(&recovery, root, "a/b.dbml").unwrap(), None);
        assert_eq!(list_drafts_at(&recovery, root).unwrap(), Vec::<String>::new());
        clear_draft_at(&recovery, root, "a/b.dbml").unwrap(); // 없어도 성공
        save_draft_at(&recovery, root, "a/b.dbml", "첫 줄\r\n둘째").unwrap();
        save_draft_at(&recovery, root, "a/b.dbml", "나중").unwrap();
        save_draft_at(&recovery, root, "a/b.dbml.layout.json", "{}").unwrap();
        let draft = read_draft_at(&recovery, root, "a/b.dbml").unwrap().unwrap();
        assert_eq!(draft.text, "나중");
        assert!(draft.saved_at > 1_700_000_000_000);
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&recovery).unwrap().permissions()) & 0o777, 0o700);
        fs::write(place_of(&recovery, root).join("a/.~c.dbml.1.tmp"), "").unwrap();
        assert_eq!(list_drafts_at(&recovery, root).unwrap(), vec!["a/b.dbml", "a/b.dbml.layout.json"]);
        clear_draft_at(&recovery, root, "a/b.dbml").unwrap();
        assert_eq!(read_draft_at(&recovery, root, "a/b.dbml").unwrap(), None);
    }

    #[test]
    fn saving_and_clearing_a_draft_never_touches_the_document() {
        let (recovery, root) = (temp_root(), temp_root());
        fs::write(root.join("a.dbml"), "original").unwrap();
        save_draft_at(&recovery, &root, "a.dbml", "draft").unwrap();
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "original");
        clear_draft_at(&recovery, &root, "a.dbml").unwrap();
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "original");
    }

    #[cfg(windows)]
    #[test]
    fn windows_drives_and_shares_stay_inside_recovery() {
        let recovery = Path::new(r"C:\app\recovery");
        assert_eq!(place_of(recovery, Path::new(r"d:\ws")), recovery.join("D%3A").join("ws"));
        assert_eq!(place_of(recovery, Path::new(r"\\srv\share\ws")), recovery.join("%5C%5CSRV%5CSHARE").join("ws"));
    }

    #[test]
    fn drafts_do_not_leak_between_workspaces_or_out_of_recovery() {
        let tmp = temp_root();
        let recovery = tmp.join("recovery");
        save_draft_at(&recovery, Path::new("/ws/one"), "a.dbml", "1").unwrap();
        assert_eq!(read_draft_at(&recovery, Path::new("/ws/two"), "a.dbml").unwrap(), None);
        assert_eq!(list_drafts_at(&recovery, Path::new("/ws/two")).unwrap(), Vec::<String>::new());
        // 상위 폴더를 열면 같은 파일이므로 보인다
        assert_eq!(list_drafts_at(&recovery, Path::new("/ws")).unwrap(), vec!["one/a.dbml"]);
        for bad in ["../x.dbml", "/etc/x.dbml", "a.txt", "", ".hidden.dbml"] {
            assert!(save_draft_at(&recovery, Path::new("/ws/one"), bad, "x").is_err(), "거부해야 함: {bad:?}");
            assert!(clear_draft_at(&recovery, Path::new("/ws/one"), bad).is_err(), "거부해야 함: {bad:?}");
        }
    }
}
