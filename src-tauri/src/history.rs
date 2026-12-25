//! 문서의 이전 버전 (DESIGN 42). 자동 저장은 실수도 0.5초 뒤에 파일에 쓰고, 탭을 닫으면 실행 취소도 사라진다.
//! 그래서 덮어쓰기 전 내용을 앱 데이터 폴더의 `history/<문서의 절대 경로>/<시각 ms>/doc.<확장자>`에 남긴다.
//! ERD는 텍스트와 위치 파일을 한 벌로 남긴다. 따로 남기면 되돌렸을 때 표의 자리가 맞지 않는다.
//! 코딩 에이전트의 저장(mcp/server.mjs의 keepVersion)도 같은 자리에 같은 모양으로 남긴다.

use crate::drafts::{create_private_dir, place_of};
use crate::workspace::{current_root, on_disk, open_root, read_bytes_at, read_doc_at, resolve, save_doc_at, SaveResult, WorkspaceState, LAYOUT};
use serde::Serialize;
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

/// 쉬지 않고 고치는 동안에는 이 간격으로만 남긴다. 자동 저장마다 남기면 한 시간에 수천 개가 된다.
const GAP: u64 = 60_000;
/// 고치다 멈춰 이만큼 그대로 있던 내용은 간격과 관계없이 남긴다. 붙여 넣고 30초 뒤 모두 지우는 실수에서도 되돌아갈 곳이 있다.
const SETTLED: u64 = 20_000;
const HOUR: u64 = 60 * 60_000;
const DAY: u64 = 24 * HOUR;
const KEEP: u64 = 30 * DAY;
/// 문서 하나의 이전 버전이 차지하는 상한. 그림을 넣은 보드는 하나가 수십 MB일 수 있다.
const MAX_BYTES: u64 = 100 * 1024 * 1024;
/// 다음 내용이 크게 줄어든 버전의 폴더에 두는 빈 파일. mcp/server.mjs도 같은 이름을 쓴다.
const SHRANK: &str = "before-shrink";

/// 실수로 지운 것일 수 있을 만큼 줄었는가. Emacs가 자동 저장을 멈추는 기준과 비슷하게 4분의 1 넘게 줄면 그렇다고 본다.
/// shortcut: 크기만 본다. 그림이 대부분인 보드에서 도형만 모두 지운 것은 놓친다, 그런 일을 겪으면 요소 수를 함께 센다
fn shrinks(from: u64, to: u64) -> bool {
    to * 4 < from * 3
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    /// 이 내용이 바뀌기 직전의 시각(ms). 그때까지 파일에 있던 내용이다.
    pub at: u64,
    pub bytes: u64,
    /// 이 내용 다음에 크게 줄었다.
    pub before_shrink: bool,
}

/// 버전 하나의 내용
#[derive(PartialEq)]
struct Content {
    doc: Vec<u8>,
    layout: Option<Vec<u8>>,
}

fn read_content(base: &Path, doc: &str) -> Result<Option<Content>, String> {
    let read = |rel: &str| Ok::<_, String>(read_bytes_at(base, rel)?.map(|(bytes, _)| bytes));
    let Some(text) = read(doc)? else { return Ok(None) };
    let layout = if doc.ends_with(".dbml") { read(&format!("{doc}{LAYOUT}"))? } else { None };
    Ok(Some(Content { doc: text, layout }))
}

/// 위치 파일의 버전은 그 ERD의 버전에 들어 있다.
fn doc_of(rel: &str) -> &str {
    rel.strip_suffix(LAYOUT).unwrap_or(rel)
}

/// 버전 폴더 안의 파일 이름. 문서 이름을 바꿔도 버전 폴더만 옮기면 되게 이름을 쓰지 않는다.
fn kept_name(doc: &str) -> String {
    format!("doc{}", &doc[doc.rfind('.').unwrap_or(0)..])
}

fn versions_dir(history: &Path, root: &Path, rel: &str) -> Result<PathBuf, String> {
    // MCP 서버는 링크를 푼 경로를 쓴다. Windows에서 풀면 `\\?\`가 붙어 그대로 둔다
    let real = if cfg!(unix) { fs::canonicalize(root).ok() } else { None };
    resolve(&place_of(history, real.as_deref().unwrap_or(root)), doc_of(rel))
}

fn time_of(name: &OsStr) -> Option<u64> {
    name.to_str().filter(|n| n.len() == 13 && n.bytes().all(|b| b.is_ascii_digit()))?.parse().ok()
}

/// 남긴 시각들. 오래된 것부터.
fn times_in(dir: &Path) -> Result<Vec<u64>, String> {
    let entries = match fs::read_dir(dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries.map_err(|e| e.to_string())?,
    };
    let mut times: Vec<u64> = entries.flatten().filter_map(|e| time_of(&e.file_name())).collect();
    times.sort_unstable();
    Ok(times)
}

/// 지금 디스크에 있는 내용을 남긴다. 파일이 없거나 마지막으로 남긴 것과 같으면 남기지 않는다.
fn keep_at(history: &Path, root: &Path, rel: &str, next: Option<u64>, now: u64) -> Result<(), String> {
    let doc = doc_of(rel);
    versions_dir(history, root, doc)?; // 파일을 읽기 전에 경로부터 검사한다
    read_content(root, doc)?.map_or(Ok(()), |content| keep_content(history, root, doc, &content, next, now, 1))
}

/// 최근 `recent`개의 버전에 같은 내용이 있으면 새로 남기지 않는다. `next`는 이 내용을 대신할 문서의 크기다.
/// 크게 줄기 직전의 버전에는 표시를 남겨 솎아 내지 않게 한다. 조금씩 지워 간 것은 다음 버전을 남길 때 앞 버전과 견주어 안다.
fn keep_content(history: &Path, root: &Path, doc: &str, content: &Content, next: Option<u64>, now: u64, recent: usize) -> Result<(), String> {
    let (dir, name) = (versions_dir(history, root, doc)?, kept_name(doc));
    let bytes = content.doc.len() as u64;
    let mark = |at: u64| fs::write(dir.join(at.to_string()).join(SHRANK), "").map_err(|e| e.to_string());
    let kept_bytes = |at: u64| fs::metadata(dir.join(at.to_string()).join(&name)).map_or(0, |m| m.len());
    let times = times_in(&dir)?;
    let mut same = None;
    for &at in times.iter().rev().take(recent) {
        // 크기가 다르면 읽지 않는다. 그림이 든 보드의 버전 수십 개를 다 읽으면 느리다
        if kept_bytes(at) == bytes && read_content(&dir.join(at.to_string()), &name)?.as_ref() == Some(content) {
            same = Some(at);
            break;
        }
    }
    let at = match same {
        Some(at) => at,
        None => {
            let at = (now..).find(|at| !times.contains(at)).expect("빈 시각이 있다");
            write_content(&dir, at, &name, content)?;
            if let Some(&last) = times.last().filter(|last| shrinks(kept_bytes(**last), bytes)) {
                mark(last)?;
            }
            at
        }
    };
    if next.is_some_and(|next| shrinks(bytes, next)) {
        mark(at)?;
    }
    if let Err(e) = thin(&dir, now) {
        crate::log::write(&format!("이전 버전을 정리하지 못했습니다({}): {e}", dir.display())); // 이미 남겼다
    }
    Ok(())
}

/// 문서 파일을 마지막에 쓴다. 쓰다 죽어 문서가 없는 버전은 목록에 나오지 않는다.
fn write_content(dir: &Path, at: u64, name: &str, content: &Content) -> Result<(), String> {
    let version = dir.join(at.to_string());
    create_private_dir(&version)?;
    if let Some(layout) = &content.layout {
        save_doc_at(&version, &format!("{name}{LAYOUT}"), layout, None)?;
    }
    save_doc_at(&version, name, &content.doc, None).map(drop)
}

/// 이번 저장이 덮을 내용을 남길 때인가. 시계를 되돌려도 멈추지 않고, 저장마다 남기지도 않게 가까운 버전이 있는지만 본다.
fn due(history: &Path, root: &Path, rel: &str, now: u64) -> Result<bool, String> {
    let times = times_in(&versions_dir(history, root, rel)?)?;
    let written = fs::metadata(root.join(rel)).and_then(|m| m.modified()).map_or(now, ms);
    Ok(times.iter().all(|&at| now.abs_diff(at) >= GAP) || now.abs_diff(written) >= SETTLED)
}

/// 지울 버전: 지난 한 시간은 모두 남기고, 하루까지는 한 시간에 하나, 30일까지는 하루에 하나만 남긴다.
/// 칸마다 가장 새것을 남긴다. 금요일 저녁에 지우고 껐으면 월요일에 찾는 것은 그날 아침이 아니라 지우기 직전의 내용이다.
/// 크게 줄기 직전의 것(`marked`)은 30일 동안 모두 남긴다. 지운 뒤에도 계속 고쳤으면 칸의 가장 새것은 지운 뒤의 내용이다.
fn extra(times: &[u64], marked: &HashSet<u64>, now: u64) -> HashSet<u64> {
    let mut slots = HashSet::new();
    let slot = |t: u64| match now.saturating_sub(t) {
        KEEP.. => None,
        0..HOUR => Some((0, t)),
        _ if marked.contains(&t) => Some((0, t)),
        HOUR..DAY => Some((HOUR, t / HOUR)),
        _ => Some((DAY, t / DAY)),
    };
    times.iter().rev().copied().filter(|&t| !slot(t).is_some_and(|s| slots.insert(s))).collect()
}

/// 문서 하나의 버전을 솎아 낸다. 합이 상한을 넘으면 오래된 것부터 지우되, 크게 줄기 직전의 것은 나중에 지운다.
/// 가장 새것은 크기와 관계없이 남긴다.
fn thin(dir: &Path, now: u64) -> Result<(), String> {
    let times = times_in(dir)?;
    let marked: HashSet<u64> = times.iter().copied().filter(|at| dir.join(at.to_string()).join(SHRANK).exists()).collect();
    let mut old = extra(&times, &marked, now);
    let mut kept: Vec<u64> = times.iter().rev().copied().filter(|at| !old.contains(at)).collect();
    kept.sort_by_key(|at| Some(at) != times.last() && !marked.contains(at)); // 순서를 지키는 정렬이라 저마다 새것부터다
    let mut total = 0;
    for at in kept {
        let files = fs::read_dir(dir.join(at.to_string())).map_err(|e| e.to_string())?;
        let bytes: u64 = files.flatten().filter_map(|f| Some(f.metadata().ok()?.len())).sum();
        if total > 0 && total + bytes > MAX_BYTES {
            old.insert(at);
        } else {
            total += bytes;
        }
    }
    old.iter().try_for_each(|at| fs::remove_dir_all(dir.join(at.to_string()))).map_err(|e| e.to_string())
}

/// 문서 하나의 버전을 모두 지운다. 이름이 문서처럼 끝나는 폴더 안의 문서는 건드리지 않는다.
fn clear(dir: &Path) -> Result<(), String> {
    times_in(dir)?.iter().try_for_each(|at| fs::remove_dir_all(dir.join(at.to_string()))).map_err(|e| e.to_string())
}

/// 모든 문서의 버전을 솎아 낸다. 더는 고치지 않거나 지운 문서의 내용도 30일 뒤에는 남지 않는다.
fn purge(dir: &Path, now: u64) {
    // 작업 폴더의 경로에도 숫자로만 된 폴더가 있을 수 있어, 문서 이름의 폴더 안에서만 버전으로 본다
    let of_doc = dir.file_name().is_some_and(|n| [".dbml", ".excalidraw", ".drawio"].iter().any(|ext| n.to_string_lossy().ends_with(ext)));
    if of_doc {
        if let Err(e) = thin(dir, now) {
            crate::log::write(&format!("이전 버전을 정리하지 못했습니다({}): {e}", dir.display()));
        }
    }
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        if entry.file_type().is_ok_and(|t| t.is_dir()) && !(of_doc && time_of(&entry.file_name()).is_some()) {
            purge(&entry.path(), now);
        }
    }
    let _ = fs::remove_dir(dir); // 비었을 때만 지워진다
}

fn list_at(history: &Path, root: &Path, rel: &str) -> Result<Vec<Version>, String> {
    let (dir, name) = (versions_dir(history, root, rel)?, kept_name(doc_of(rel)));
    let version = |at: u64| {
        let kept = dir.join(at.to_string());
        Some(Version { at, bytes: fs::metadata(kept.join(&name)).ok()?.len(), before_shrink: kept.join(SHRANK).exists() })
    };
    Ok(times_in(&dir)?.into_iter().rev().filter_map(version).collect())
}

/// 그 시각의 글. 경로가 위치 파일이면 함께 남긴 위치 파일의 글이다.
fn read_at(history: &Path, root: &Path, rel: &str, at: u64) -> Result<String, String> {
    let doc = doc_of(rel);
    let kept = versions_dir(history, root, doc)?.join(at.to_string());
    let name = kept_name(doc) + &rel[doc.len()..];
    Ok(read_doc_at(&kept, &name)?.ok_or("그 버전이 없습니다. 오래되어 지워졌을 수 있습니다")?.text)
}

/// 그 시각의 내용으로 되돌린다. 지금 내용을 먼저 남기고, 남기지 못하면 되돌리지 않는다.
/// 맞는 버전을 찾으려고 이것저것 되돌려 보는 동안 같은 내용이 목록에 쌓이지 않게, 어느 버전에든 있으면 또 남기지 않는다.
fn restore_at(history: &Path, root: &Path, rel: &str, at: u64, now: u64) -> Result<(), String> {
    let doc = doc_of(rel);
    let kept = versions_dir(history, root, doc)?.join(at.to_string());
    let content = read_content(&kept, &kept_name(doc))?.ok_or("그 버전이 없습니다. 오래되어 지워졌을 수 있습니다")?;
    let before = read_content(root, doc)?;
    if let Some(before) = &before {
        keep_content(history, root, doc, before, Some(content.doc.len() as u64), now, usize::MAX)?;
    }
    let write = |rel: &str, bytes: &[u8]| {
        let version = read_bytes_at(root, rel)?.map(|(_, version)| version);
        match save_doc_at(root, rel, bytes, version.as_deref())? {
            SaveResult::Saved { .. } => Ok(()),
            SaveResult::Conflict { .. } => Err(format!("그 사이 {rel}이(가) 바뀌어 되돌리지 않았습니다. 다시 해 주세요")),
        }
    };
    write(doc, &content.doc)?;
    let Some(layout) = &content.layout else { return Ok(()) };
    write(&format!("{doc}{LAYOUT}"), layout).map_err(|e| {
        // 텍스트만 되돌리면 표의 자리가 맞지 않는다. 한쪽이 실패하면 둘 다 되돌리기 전으로 둔다
        let undone = match &before {
            Some(before) => write(doc, &before.doc),
            None => fs::remove_file(root.join(doc)).map_err(|e| e.to_string()),
        };
        match undone {
            Ok(()) => format!("위치 파일을 쓰지 못해 문서도 되돌리기 전 그대로 두었습니다: {e}"),
            Err(undo) => format!("문서는 되돌렸지만 위치 파일은 쓰지 못했습니다: {e} (문서를 다시 돌려놓지도 못했습니다: {undo})"),
        }
    })
}

/// 편집기가 들고 있던 내용을 남긴다. 디스크에는 이미 다른 프로그램이 쓴 내용이 있어 읽어서는 남길 수 없다.
fn keep_shown_at(history: &Path, root: &Path, rel: &str, shown: &Content, now: u64) -> Result<(), String> {
    let on_disk = fs::metadata(resolve(root, doc_of(rel))?).map_or(0, |m| m.len());
    keep_content(history, root, doc_of(rel), shown, Some(on_disk), now, usize::MAX)
}

/// 앱에서 문서를 옮기면 버전도 새 이름으로 옮긴다.
fn move_at(history: &Path, root: &Path, from: &str, to: &str) -> Result<(), String> {
    let (src, dst) = (versions_dir(history, root, from)?, versions_dir(history, root, to)?);
    let times = times_in(&src)?;
    if times.is_empty() {
        return Ok(());
    }
    create_private_dir(&dst)?;
    times.iter().try_for_each(|at| fs::rename(src.join(at.to_string()), dst.join(at.to_string()))).map_err(|e| e.to_string())
}

fn history_dir(app: &AppHandle) -> Result<PathBuf, String> {
    crate::drafts::private_dir(app, "history")
}

fn ms(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH).map_or(0, |t| t.as_millis() as u64)
}

fn now() -> u64 {
    ms(SystemTime::now())
}

/// 저장하기 직전에 부른다. `next`는 쓸 내용의 크기다. 버전을 남기지 못해도 저장은 한다. 막으면 더 많이 잃는다.
/// 대신 이유를 돌려주어 화면이 알리게 한다. 조용히 실패하면 되돌리려 할 때에야 버전이 없는 것을 안다.
/// replacing: 다른 프로그램이 쓴 내용을 내 내용으로 덮는다. 편집기에 연 적이 없어 실행 취소로도 돌아갈 수 없으므로,
/// 간격과 관계없이 남기고 남기지 못하면 덮지 않는다. 크게 줄어드는 저장도 간격과 관계없이 남긴다.
fn before_save_at(history: &Path, root: &Path, rel: &str, next: u64, replacing: bool, now: u64) -> Result<Option<String>, String> {
    let next = (doc_of(rel) == rel).then_some(next); // 위치 파일은 표를 지우면 함께 준다
    let keep = || {
        let on_disk = fs::metadata(resolve(root, rel)?).map_or(0, |m| m.len());
        if replacing || next.is_some_and(|next| shrinks(on_disk, next)) || due(history, root, rel, now)? {
            keep_at(history, root, rel, next, now)?;
        }
        Ok(())
    };
    match keep() {
        Err(e) if replacing => Err(format!("디스크 내용을 이전 버전에 남기지 못해 덮어쓰지 않았습니다: {e}")),
        Err(e) => Ok(Some(e)),
        Ok(()) => Ok(None),
    }
}

pub fn before_save(app: &AppHandle, root: &Path, rel: &str, next: usize, replacing: bool) -> Result<Option<String>, String> {
    before_save_at(&history_dir(app)?, root, rel, next as u64, replacing, now())
}

/// 문서는 이미 옮겼으므로 실패해도 기록만 한다.
pub fn after_move(app: &AppHandle, root: &Path, from: &str, to: &str) {
    if let Err(e) = history_dir(app).and_then(|history| move_at(&history, root, from, to)) {
        crate::log::write(&format!("{from}의 이전 버전을 {to}로 옮기지 못했습니다: {e}"));
    }
}

/// 앱을 켤 때와 그 뒤 하루마다 뒤에서 정리한다. 며칠씩 켜 두어도 지난 내용이 쌓이지 않는다.
pub fn clean_up(app: &AppHandle) {
    if let Ok(history) = history_dir(app) {
        let app = app.clone();
        std::thread::spawn(move || {
            crate::drafts::leave_roaming(&app, "history");
            loop {
                purge(&history, now());
                std::thread::sleep(Duration::from_millis(DAY));
            }
        });
    }
}

#[tauri::command]
pub async fn list_versions(app: AppHandle, state: State<'_, WorkspaceState>, path: String) -> Result<Vec<Version>, String> {
    let root = current_root(&state)?;
    on_disk(move || list_at(&history_dir(&app)?, &root, &path)).await
}

#[tauri::command]
pub async fn read_version(app: AppHandle, state: State<'_, WorkspaceState>, path: String, at: u64) -> Result<String, String> {
    let root = current_root(&state)?;
    on_disk(move || read_at(&history_dir(&app)?, &root, &path, at)).await
}

#[tauri::command]
pub async fn keep_version(app: AppHandle, state: State<'_, WorkspaceState>, path: String, text: String, layout: Option<String>) -> Result<(), String> {
    let shown = Content { doc: text.into_bytes(), layout: layout.map(String::into_bytes) };
    let root = current_root(&state)?;
    on_disk(move || keep_shown_at(&history_dir(&app)?, &root, &path, &shown, now())).await
}

/// 문서 하나의 이전 버전을 지운다. 경로가 없으면 모든 작업 폴더의 것을 지운다.
#[tauri::command]
pub async fn clear_versions(app: AppHandle, state: State<'_, WorkspaceState>, path: Option<String>) -> Result<(), String> {
    let history = history_dir(&app)?;
    match path {
        Some(path) => clear(&versions_dir(&history, &current_root(&state)?, &path)?),
        None => match fs::remove_dir_all(&history) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        },
    }
}

/// 앱 안의 저장과 줄을 세운다.
#[tauri::command]
pub async fn restore_version(app: AppHandle, path: String, at: u64) -> Result<(), String> {
    on_disk(move || {
        let state = app.state::<WorkspaceState>();
        let guard = open_root(&state)?;
        restore_at(&history_dir(&app)?, guard.as_ref().ok_or("작업 폴더가 열려 있지 않습니다")?, &path, at, now())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::tests::temp_root;

    const T: u64 = 1_766_500_000_000;

    fn write(root: &Path, rel: &str, body: impl AsRef<[u8]>) {
        let path = root.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, body).unwrap();
    }
    fn text(root: &Path, rel: &str) -> String {
        fs::read_to_string(root.join(rel)).unwrap()
    }
    fn times(history: &Path, root: &Path, rel: &str) -> Vec<u64> {
        list_at(history, root, rel).unwrap().iter().map(|v| v.at).collect()
    }

    #[test]
    fn an_autosaved_mistake_can_be_undone_and_redone() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "db/a.dbml", "Table a {}");
        write(&root, "db/a.dbml.layout.json", "{\"version\":1}");
        keep_at(&history, &root, "db/a.dbml", None, T).unwrap();
        write(&root, "db/a.dbml", ""); // 모두 지운 것이 저장됐다
        write(&root, "db/a.dbml.layout.json", "{}");

        restore_at(&history, &root, "db/a.dbml", T, T + 5).unwrap();
        assert_eq!((text(&root, "db/a.dbml"), text(&root, "db/a.dbml.layout.json")), ("Table a {}".into(), "{\"version\":1}".into()));
        assert_eq!(times(&history, &root, "db/a.dbml"), vec![T + 5, T], "되돌리기 전 내용도 1분이 지나지 않았어도 남는다");
        restore_at(&history, &root, "db/a.dbml", T + 5, T + 9).unwrap();
        assert_eq!((text(&root, "db/a.dbml"), text(&root, "db/a.dbml.layout.json")), ("".into(), "{}".into()));
        assert_eq!(times(&history, &root, "db/a.dbml"), vec![T + 5, T], "되돌려 보는 동안 같은 내용이 쌓이지 않는다");
    }

    /// 앱의 저장처럼 남기고 쓴다. 파일의 수정 시각도 그 시각으로 맞춘다.
    fn save(history: &Path, root: &Path, rel: &str, body: &str, at: u64) {
        assert_eq!(before_save_at(history, root, rel, body.len() as u64, false, at), Ok(None));
        write(root, rel, body);
        fs::File::options().write(true).open(root.join(rel)).unwrap().set_modified(UNIX_EPOCH + Duration::from_millis(at)).unwrap();
    }
    fn kept_texts(history: &Path, root: &Path, rel: &str) -> Vec<(String, bool)> {
        let (dir, name) = (versions_dir(history, root, rel).unwrap(), kept_name(rel));
        list_at(history, root, rel).unwrap().iter().map(|v| (text(&dir.join(v.at.to_string()), &name), v.before_shrink)).collect()
    }

    #[test]
    fn content_before_a_big_deletion_survives_the_weekend_and_a_day_of_editing() {
        let nine = T / DAY * DAY;
        let full = "x".repeat(10_000);
        // 10분마다 고친다. 17:50에 절반을 지우고 끈 날과, 14:00에 지우고 저녁까지 도로 채워 간 날
        for deleted in [53, 30] {
            let (history, root) = (temp_root(), temp_root());
            for step in 0..=53 {
                let body = if step < deleted { full.as_str() } else { &full[..5_000 + 150 * (step - deleted)] };
                save(&history, &root, "a.dbml", &format!("{body}{step}"), nine + step as u64 * 10 * GAP);
            }
            thin(&versions_dir(&history, &root, "a.dbml").unwrap(), nine + 3 * DAY).unwrap();
            let expected = (format!("{full}{}", deleted - 1), true);
            assert!(kept_texts(&history, &root, "a.dbml").contains(&expected), "{deleted}번째 저장에서 지우기 직전 내용이 없다");
        }
    }

    #[test]
    fn a_big_deletion_is_noticed_between_versions_and_when_it_is_gradual() {
        let (history, root) = (temp_root(), temp_root());
        let start = now();
        save(&history, &root, "a.drawio", "0123456789", start);
        save(&history, &root, "a.drawio", "0123456789a", start + GAP);
        save(&history, &root, "a.drawio", "0123456789ab", start + GAP + 1000);
        assert_eq!(kept_texts(&history, &root, "a.drawio"), vec![("0123456789".into(), false)]);
        save(&history, &root, "a.drawio", "", start + GAP + 2000); // 1분이 되지 않았다
        assert_eq!(kept_texts(&history, &root, "a.drawio"), vec![("0123456789ab".into(), true), ("0123456789".into(), false)]);
        // 한 번에 조금씩 지운다
        for (i, len) in (0..10).rev().enumerate() {
            save(&history, &root, "b.dbml", &"x".repeat(100 + 20 * len), start + i as u64 * 1000);
        }
        save(&history, &root, "b.dbml", "다음", start + GAP);
        assert_eq!(kept_texts(&history, &root, "b.dbml").last().unwrap(), &("x".repeat(280), true));
        // 위치 파일만 줄어든 것은 세지 않는다
        write(&root, "c.dbml", "T");
        write(&root, "c.dbml.layout.json", "0123456789");
        keep_at(&history, &root, "c.dbml", None, start).unwrap();
        assert_eq!(before_save_at(&history, &root, "c.dbml.layout.json", 1, false, start + 1), Ok(None));
        assert_eq!(kept_texts(&history, &root, "c.dbml"), vec![("T".into(), false)]);
    }

    #[test]
    fn versions_are_kept_once_a_minute_or_after_a_pause() {
        let (history, root) = (temp_root(), temp_root());
        let start = now();
        let write_at = |body: &str, at: u64| {
            write(&root, "a.excalidraw", body);
            fs::File::options().write(true).open(root.join("a.excalidraw")).unwrap().set_modified(UNIX_EPOCH + Duration::from_millis(at)).unwrap();
        };
        assert!(due(&history, &root, "a.excalidraw", start).unwrap());
        keep_at(&history, &root, "a.excalidraw", None, start).unwrap(); // 아직 없는 파일
        assert_eq!(times(&history, &root, "a.excalidraw"), Vec::<u64>::new());
        write_at("1", start);
        keep_at(&history, &root, "a.excalidraw", None, start).unwrap();
        // 쉬지 않고 고친다
        write_at("2", start + GAP - 1000);
        assert!(!due(&history, &root, "a.excalidraw", start + GAP - 1).unwrap());
        assert!(due(&history, &root, "a.excalidraw", start + GAP).unwrap());
        // 고치다 멈춘 내용은 1분이 되지 않아도 남긴다
        write_at("3", start + 1000);
        assert!(!due(&history, &root, "a.excalidraw", start + SETTLED + 999).unwrap());
        assert!(due(&history, &root, "a.excalidraw", start + SETTLED + 1000).unwrap());
        // 시계를 되돌려도 멈추지 않고, 저장마다 남기지도 않는다
        write_at("4", start - DAY);
        assert!(due(&history, &root, "a.excalidraw", start - DAY + 1).unwrap());
        keep_at(&history, &root, "a.excalidraw", None, start - DAY + 1).unwrap();
        assert!(!due(&history, &root, "a.excalidraw", start - DAY + 2).unwrap());
    }

    #[test]
    fn saving_goes_on_without_a_version_but_replacing_unseen_content_does_not() {
        let root = temp_root();
        write(&root, "a.dbml", "밖에서 쓴 것");
        write(&root, "history", "폴더를 만들 수 없는 자리");
        let blocked = root.join("history");
        assert!(before_save_at(&blocked, &root, "a.dbml", 1, false, T).unwrap().is_some(), "저장은 하고 이유를 돌려준다");
        assert!(before_save_at(&blocked, &root, "a.dbml", 1, true, T).unwrap_err().contains("덮어쓰지 않았습니다"));
        let history = temp_root();
        assert_eq!(before_save_at(&history, &root, "a.dbml", 1, true, T), Ok(None));
        write(&root, "a.dbml", "곧이어 또 밖에서 쓴 것");
        before_save_at(&history, &root, "a.dbml", 1, true, T + 1).unwrap();
        assert_eq!(times(&history, &root, "a.dbml"), vec![T + 1, T], "간격과 관계없이 남긴다");
    }

    #[test]
    fn the_same_content_is_not_kept_twice_in_a_row() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "a.excalidraw", "1");
        keep_at(&history, &root, "a.excalidraw", None, T).unwrap();
        keep_at(&history, &root, "a.excalidraw", None, T + GAP).unwrap();
        assert_eq!(times(&history, &root, "a.excalidraw"), vec![T]);
        write(&root, "a.excalidraw", "22");
        keep_at(&history, &root, "a.excalidraw", None, T + GAP).unwrap();
        assert_eq!(list_at(&history, &root, "a.excalidraw").unwrap(), vec![Version { at: T + GAP, bytes: 2, before_shrink: false }, Version { at: T, bytes: 1, before_shrink: false }]);
        // 고쳤다가 처음으로 돌아온 내용은 남긴다. 그 시각에 무엇이 있었는지 알 수 있어야 한다
        write(&root, "a.excalidraw", "1");
        keep_at(&history, &root, "a.excalidraw", None, T + 2 * GAP).unwrap();
        assert_eq!(times(&history, &root, "a.excalidraw"), vec![T + 2 * GAP, T + GAP, T]);
    }

    #[test]
    fn moving_the_layout_alone_also_keeps_the_pair() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "a.dbml", "T");
        write(&root, "a.dbml.layout.json", "before");
        let start = now();
        keep_at(&history, &root, "a.dbml.layout.json", None, start).unwrap();
        write(&root, "a.dbml.layout.json", "after");
        assert!(!due(&history, &root, "a.dbml", start + 1).unwrap(), "텍스트와 위치 파일은 간격도 함께 센다");
        restore_at(&history, &root, "a.dbml", start, start + 1).unwrap();
        assert_eq!(text(&root, "a.dbml.layout.json"), "before");
    }

    #[test]
    fn every_format_comes_back_byte_for_byte_after_damage() {
        let (history, root) = (temp_root(), temp_root());
        for (i, rel) in ["a.dbml", "a.dbml.layout.json", "b.excalidraw", "c.drawio"].into_iter().enumerate() {
            let good = format!("{rel} 처음\r\n둘째 줄\u{feff}");
            write(&root, rel, &good);
            let at = T + 10 * i as u64;
            assert_eq!(before_save_at(&history, &root, rel, 0, true, at), Ok(None));
            for damage in [&b""[..], &[0xff, 0x00], b"<<<<<<< HEAD"] {
                write(&root, rel, damage);
                restore_at(&history, &root, rel, at, at + 1).unwrap();
                assert_eq!(fs::read(root.join(rel)).unwrap(), good.as_bytes(), "{rel}");
            }
        }
    }

    // 쓰기만 막는 방법이 운영체제마다 달라 macOS에서만 본다
    #[cfg(target_os = "macos")]
    #[test]
    fn an_erd_is_restored_whole_or_not_at_all() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "a.dbml", "처음");
        write(&root, "a.dbml.layout.json", "처음 자리");
        keep_at(&history, &root, "a.dbml", None, T).unwrap();
        write(&root, "a.dbml", "지금");
        write(&root, "a.dbml.layout.json", "지금 자리");
        let lock = |flag: &str| assert!(std::process::Command::new("/usr/bin/chflags").arg(flag).arg(root.join("a.dbml.layout.json")).status().unwrap().success());
        lock("uchg");
        let failed = restore_at(&history, &root, "a.dbml", T, T + 1);
        fs::rename(root.join("a.dbml"), root.join("b.dbml")).unwrap();
        let failed_without_file = restore_at(&history, &root, "a.dbml", T, T + 2);
        lock("nouchg");
        assert!(failed.unwrap_err().contains("되돌리기 전 그대로"));
        assert_eq!((text(&root, "b.dbml"), text(&root, "a.dbml.layout.json")), ("지금".into(), "지금 자리".into()));
        assert!(failed_without_file.is_err());
        assert!(!root.join("a.dbml").exists(), "없던 문서를 위치 없이 만들지 않는다");
    }

    #[test]
    fn content_only_the_editor_holds_is_kept_once() {
        let (history, root) = (temp_root(), temp_root());
        let shown = |doc: &str, layout: &str| Content { doc: doc.into(), layout: Some(layout.into()) };
        write(&root, "a.dbml", "다른 프로그램이 쓴 것"); // 디스크에는 이미 없는 내용을 남긴다
        keep_shown_at(&history, &root, "a.dbml", &shown("내 것", "자리"), T).unwrap();
        keep_shown_at(&history, &root, "a.dbml", &shown("내 것 둘", "자리"), T).unwrap(); // 같은 ms
        keep_shown_at(&history, &root, "a.dbml.layout.json", &shown("내 것", "자리"), T + 5).unwrap();
        assert_eq!(kept_texts(&history, &root, "a.dbml"), vec![("내 것 둘".into(), false), ("내 것".into(), false)]);
        fs::remove_file(root.join("a.dbml")).unwrap();
        keep_shown_at(&history, &root, "a.dbml", &shown("내 것", "자리"), T + 6).unwrap();
        assert_eq!(kept_texts(&history, &root, "a.dbml")[1], ("내 것".into(), true), "밖에서 지워진 문서의 내용은 솎아 내지 않는다");
        restore_at(&history, &root, "a.dbml", T, T + 7).unwrap();
        assert_eq!((text(&root, "a.dbml"), text(&root, "a.dbml.layout.json")), ("내 것".into(), "자리".into()));
        assert!(keep_shown_at(&history, &root, "../a.dbml", &shown("", ""), T).is_err());
    }

    #[test]
    fn clearing_one_document_leaves_the_others() {
        let (history, root) = (temp_root(), temp_root());
        for rel in ["a.dbml", "a.dbml/b.dbml"] {
            keep_shown_at(&history, &root, rel, &Content { doc: "1".into(), layout: None }, T).unwrap();
        }
        clear(&versions_dir(&history, &root, "a.dbml").unwrap()).unwrap();
        clear(&versions_dir(&history, &root, "none.dbml").unwrap()).unwrap();
        assert_eq!((times(&history, &root, "a.dbml"), times(&history, &root, "a.dbml/b.dbml")), (vec![], vec![T]));
    }

    #[test]
    fn a_broken_or_deleted_file_can_be_restored() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "a.drawio", "<mxfile/>");
        keep_at(&history, &root, "a.drawio", None, T).unwrap();
        write(&root, "a.drawio", [0xff, 0xfe, 0x00]); // 글자로 읽을 수 없는 내용
        restore_at(&history, &root, "a.drawio", T, T + 1).unwrap();
        assert_eq!(text(&root, "a.drawio"), "<mxfile/>");
        assert_eq!(times(&history, &root, "a.drawio"), vec![T + 1, T]);
        fs::remove_file(root.join("a.drawio")).unwrap();
        restore_at(&history, &root, "a.drawio", T, T + 2).unwrap();
        assert_eq!(text(&root, "a.drawio"), "<mxfile/>");
    }

    #[test]
    fn old_versions_thin_out_but_the_end_of_each_period_stays() {
        let now = T + 100 * DAY;
        let start = |step: u64, back: u64| (now / step - back) * step; // 칸의 시작
        let day = start(DAY, 5);
        let hour = start(HOUR, 3);
        let recent = now - 50 * 60_000;
        let mut times = vec![now - KEEP - 1, day + 1, day + 2, day + 3 * HOUR, hour + 1, hour + 2, recent, recent + 1, now + DAY];
        times.sort_unstable();
        let none = HashSet::new();
        assert_eq!(extra(&times, &none, now), HashSet::from([now - KEEP - 1, day + 1, day + 2, hour + 1]));
        // 크게 줄기 직전의 것은 칸마다 하나와 별도로 남고, 30일이 지나면 함께 지운다
        let marked = HashSet::from([now - KEEP - 1, day + 1, hour + 2]);
        assert_eq!(extra(&times, &marked, now), HashSet::from([now - KEEP - 1, day + 2]));
        // 1분마다 고치며 시간이 흘러도 칸마다 하나가 남는다. 앞뒤 간격으로 고르면 경계를 넘을 때마다 지워져 하나도 남지 않는다
        let mut kept: Vec<u64> = Vec::new();
        for minute in 0..3 * 24 * 60 {
            let at = T + minute * GAP;
            kept.push(at);
            let gone = extra(&kept, &none, at);
            kept.retain(|t| !gone.contains(t));
        }
        let end = *kept.last().unwrap();
        assert_eq!(kept.iter().filter(|t| end - **t < HOUR).count(), 60);
        assert!((23..=24).contains(&kept.iter().filter(|t| (HOUR..DAY).contains(&(end - **t))).count()));
        assert!((2..=3).contains(&kept.iter().filter(|t| end - **t >= DAY).count()));
    }

    #[test]
    fn a_large_document_keeps_fewer_versions_but_always_the_newest() {
        let (history, root) = (temp_root(), temp_root());
        let sparse = |at: u64, bytes: u64| {
            let dir = versions_dir(&history, &root, "a.excalidraw").unwrap().join(at.to_string());
            fs::create_dir_all(&dir).unwrap();
            fs::File::create(dir.join("doc.excalidraw")).unwrap().set_len(bytes).unwrap();
        };
        (0..4).for_each(|i| sparse(T + i, MAX_BYTES / 2));
        thin(&versions_dir(&history, &root, "a.excalidraw").unwrap(), T + 4).unwrap();
        assert_eq!(times(&history, &root, "a.excalidraw"), vec![T + 3, T + 2]);
        // 크게 줄기 직전의 것은 상한 안에서 먼저 남는다
        fs::write(versions_dir(&history, &root, "a.excalidraw").unwrap().join((T + 2).to_string()).join(SHRANK), "").unwrap();
        sparse(T + 4, 10);
        sparse(T + 5, MAX_BYTES / 2);
        thin(&versions_dir(&history, &root, "a.excalidraw").unwrap(), T + 5).unwrap();
        assert_eq!(times(&history, &root, "a.excalidraw"), vec![T + 5, T + 2]);
        sparse(T + 6, MAX_BYTES * 2);
        thin(&versions_dir(&history, &root, "a.excalidraw").unwrap(), T + 6).unwrap();
        assert_eq!(times(&history, &root, "a.excalidraw"), vec![T + 6]);
    }

    #[test]
    fn purge_forgets_old_content_everywhere_and_ignores_numeric_folders() {
        let (history, base) = (temp_root(), temp_root());
        let root = base.join("1766500000000/ws"); // 버전처럼 생긴 폴더 이름
        write(&root, "old.dbml", "1");
        write(&root, "sub/new.drawio", "2");
        keep_at(&history, &root, "old.dbml", None, T).unwrap();
        keep_at(&history, &root, "sub/new.drawio", None, T + KEEP).unwrap();
        purge(&history, T + KEEP + 1);
        assert_eq!(times(&history, &root, "old.dbml"), Vec::<u64>::new());
        assert_eq!(times(&history, &root, "sub/new.drawio"), vec![T + KEEP]);
        assert!(!versions_dir(&history, &root, "old.dbml").unwrap().exists());
        purge(&history, T + 3 * KEEP);
        assert!(!history.exists(), "빈 폴더를 남기지 않는다");
    }

    #[test]
    fn versions_follow_a_renamed_document() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "a.dbml", "1");
        keep_at(&history, &root, "a.dbml", None, T).unwrap();
        fs::rename(root.join("a.dbml"), root.join("b.dbml")).unwrap();
        write(&root, "b.dbml", "2");
        move_at(&history, &root, "a.dbml", "sub/b.dbml").unwrap();
        move_at(&history, &root, "sub/b.dbml", "b.dbml").unwrap();
        move_at(&history, &root, "none.dbml", "x.dbml").unwrap();
        restore_at(&history, &root, "b.dbml", T, T + 1).unwrap();
        assert_eq!(text(&root, "b.dbml"), "1");
        assert_eq!(times(&history, &root, "a.dbml"), Vec::<u64>::new());
    }

    #[test]
    fn versions_stay_private_and_inside_history() {
        let (history, root) = (temp_root(), temp_root());
        write(&root, "a.dbml", "1");
        keep_at(&history.join("history"), &root, "a.dbml", None, T).unwrap();
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(history.join("history")).unwrap().permissions()) & 0o777, 0o700);
        for bad in ["../a.dbml", "/etc/a.dbml", "a.txt", ".git/x", ""] {
            assert!(keep_at(&history, &root, bad, None, T).is_err(), "거부해야 함: {bad:?}");
            assert!(restore_at(&history, &root, bad, T, T).is_err(), "거부해야 함: {bad:?}");
        }
        assert!(restore_at(&history, &root, "a.dbml", T + 7, T + 8).unwrap_err().contains("그 버전이 없습니다"));
        assert_eq!(text(&root, "a.dbml"), "1");
    }

    // mcp/server.test.mjs도 같은 자리를 검사한다
    #[cfg(unix)]
    #[test]
    fn the_place_is_the_same_as_the_mcp_server_uses() {
        assert_eq!(
            versions_dir(Path::new("/data/history"), Path::new("/ws/한글 폴더"), "db/a.dbml.layout.json").unwrap(),
            Path::new("/data/history/ws/한글 폴더/db/a.dbml")
        );
        assert_eq!(kept_name("db/a.b.dbml"), "doc.dbml");
    }
}
