//! 대화상자는 Rust가 띄운다. 프런트엔드는 임의의 경로를 작업 폴더로 지정할 수 없다.

use crate::workspace::{open_root, remember_workspace, to_workspace, Workspace, WorkspaceState};
use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::io::Read;
use std::path::Path;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

/// 가져올 파일의 상한. 실수로 고른 큰 파일을 통째로 메모리에 올려 앱이 멈추지 않게 한다.
const MAX_IMPORT_BYTES: u64 = 10 * 1024 * 1024;

#[derive(Serialize)]
pub struct ImportedFile {
    /// 확장자를 뺀 파일 이름. 새 문서 이름의 기본값으로 쓴다.
    pub name: String,
    pub text: String,
}

#[tauri::command]
pub async fn pick_workspace(app: AppHandle, state: State<'_, WorkspaceState>) -> Result<Option<Workspace>, String> {
    let Some(picked) = app.dialog().file().set_title("작업 폴더 열기").blocking_pick_folder() else {
        return Ok(None);
    };
    let root = picked.into_path().map_err(|e| e.to_string())?;
    // 기억에 실패하면 폴더도 바꾸지 않는다. 재시작 후 다른 폴더가 열리는 어긋남을 막는다.
    remember_workspace(&app, &root)?;
    let workspace = to_workspace(&root);
    *open_root(&state)? = Some(root);
    Ok(Some(workspace))
}

/// 사용자가 고른 SQL 파일을 읽는다. 작업 폴더 밖의 파일이어도 되고, 경로는 프런트엔드에 넘기지 않는다.
#[tauri::command]
pub async fn import_sql_file(app: AppHandle) -> Result<Option<ImportedFile>, String> {
    let Some(picked) = app.dialog().file().set_title("가져올 SQL 파일").add_filter("SQL", &["sql"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let text = read_import(&path, MAX_IMPORT_BYTES)?;
    let name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(Some(ImportedFile { name, text }))
}

/// 상한까지만 읽어 UTF-8로 바꾼다. 크기는 메타데이터가 아니라 실제로 읽은 양으로 판단한다.
fn read_import(path: &Path, max: u64) -> Result<String, String> {
    let mut bytes = Vec::new();
    std::fs::File::open(path).and_then(|file| file.take(max + 1).read_to_end(&mut bytes)).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > max {
        return Err(format!("파일이 너무 큽니다. {}MB까지 가져올 수 있습니다", max / 1024 / 1024));
    }
    let text = String::from_utf8(bytes).map_err(|_| "UTF-8 텍스트 파일이 아닙니다".to_string())?;
    // Windows 편집기가 붙이는 BOM을 PostgreSQL·MySQL 파서는 보이지 않는 문법 오류로 본다
    Ok(text.strip_prefix('\u{feff}').map(str::to_owned).unwrap_or(text))
}

#[cfg(test)]
mod tests {
    use super::read_import;

    #[test]
    fn read_import_strips_bom_and_rejects_large_or_binary_files() {
        let dir = std::env::temp_dir().join(format!("daedalus-import-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.sql");

        std::fs::write(&file, "\u{feff}CREATE TABLE a (id int);").unwrap();
        assert_eq!(read_import(&file, 100).unwrap(), "CREATE TABLE a (id int);");

        std::fs::write(&file, "x".repeat(101)).unwrap();
        assert!(read_import(&file, 100).unwrap_err().starts_with("파일이 너무 큽니다"));
        std::fs::write(&file, "x".repeat(100)).unwrap();
        assert_eq!(read_import(&file, 100).unwrap().len(), 100);

        std::fs::write(&file, [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(read_import(&file, 100).unwrap_err(), "UTF-8 텍스트 파일이 아닙니다");

        std::fs::remove_dir_all(&dir).unwrap();
    }
}

/// 본문(raw 바이트)을 저장 대화상자에서 고른 경로에 쓴다. 헤더 `x-name`은 퍼센트 인코딩한 제안 파일 이름이다.
/// 덮어쓰기는 macOS 저장 대화상자가 먼저 묻는다. 저장한 경로를, 취소하면 None을 돌려준다.
#[tauri::command]
pub async fn export_file(app: AppHandle, request: Request<'_>) -> Result<Option<String>, String> {
    let decoded;
    let bytes: &[u8] = match request.body() {
        InvokeBody::Raw(raw) => raw,
        // ipc:// 요청이 한 번 실패하면 Tauri는 그 뒤로 postMessage를 쓰고, 바이트를 JSON 숫자 배열로 보낸다
        InvokeBody::Json(serde_json::Value::Array(items)) => {
            decoded = items
                .iter()
                .map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()))
                .collect::<Option<Vec<u8>>>()
                .ok_or("내보낼 내용이 바이트가 아닙니다")?;
            &decoded
        }
        _ => return Err("내보낼 내용이 바이트가 아닙니다".into()),
    };
    let suggested = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned())
        .unwrap_or_default();
    // 제안 이름은 대화상자의 기본값으로만 쓴다. 경로 구성요소가 들어 있어도 파일 이름만 남긴다.
    let file_name = Path::new(&suggested).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = Path::new(&file_name).extension().map(|e| e.to_string_lossy().into_owned()).unwrap_or_default();
    let mut dialog = app.dialog().file().set_title("내보내기").set_file_name(&file_name);
    if !ext.is_empty() {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext.as_str()]);
    }
    let Some(picked) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(Some(path.to_string_lossy().into_owned()))
}
