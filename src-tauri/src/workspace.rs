//! 작업 폴더: 경로 검증, 문서 목록, 읽기, 충돌 검사를 거친 원자적 저장.
//! 프런트엔드가 넘긴 경로는 신뢰 경계를 넘는 입력이므로 `resolve`에서만 검사하고, 그 뒤로는 믿는다.

use serde::Serialize;
use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize, Clone, Debug)]
pub struct Workspace {
    pub root: String,
    pub name: String,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum DocKind {
    Erd,
    Board,
    Drawio,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocEntry {
    pub path: String,
    pub kind: DocKind,
    /// OneDrive나 iCloud에만 있는 파일. 읽으면 내려받으므로 미리 보기에서 읽지 않는다.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub online_only: bool,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocSnapshot {
    pub text: String,
    pub version: String,
    /// 쓰기를 막아 둔 파일. 저장을 거부하므로 화면이 고치기 전에 알린다.
    pub read_only: bool,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "status", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum SaveResult {
    Saved { version: String },
    /// `disk_version`이 None이면 디스크에서 파일이 사라졌다.
    Conflict { disk_version: Option<String> },
}

/// 저장 명령이 돌려주는 값
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    #[serde(flatten)]
    result: SaveResult,
    /// 저장은 했지만 덮은 내용을 이전 버전에 남기지 못한 이유
    history_error: Option<String>,
}

/// 열린 작업 폴더. 같은 경로를 두 잠금에 둔다. `set_root`만 고친다.
#[derive(Default)]
pub struct WorkspaceState {
    /// 저장하는 동안 쥐어서 앱 안의 저장끼리는 "버전 확인 → 쓰기"가 끼어들지 않게 한다.
    saving: Mutex<Option<PathBuf>>,
    /// 경로만 볼 때 쓴다. 응답 없는 네트워크 드라이브에 저장이 붙잡혀도 읽기와 복구본은 기다리지 않는다.
    root: Mutex<Option<PathBuf>>,
}

const DOC_EXTENSIONS: [&str; 4] = [".dbml.layout.json", ".dbml", ".excalidraw", ".drawio"];
/// ERD의 위치 파일은 `<이름>.dbml.layout.json`이다.
pub(crate) const LAYOUT: &str = ".layout.json";
const SKIP_DIRS: [&str; 1] = ["node_modules"];
const MAX_DEPTH: usize = 8;
const MB: u64 = 1024 * 1024;
/// 문서 하나의 상한. 실수로 이름이 같은 큰 파일을 열어 메모리를 다 쓰거나 화면이 멈추지 않게 한다.
const MAX_DOC_BYTES: u64 = 200 * MB;

/// 화면과 주고받는 경로는 어느 운영체제에서나 `/`로 나눈다.
pub(crate) fn rel_text(rel: &Path) -> String {
    let text = rel.to_string_lossy();
    if cfg!(windows) { text.replace('\\', "/") } else { text.into_owned() }
}

/// Windows가 다른 파일로 푸는 이름을 거른다: `a:b`는 a의 숨은 스트림, 끝의 점·공백은 사라짐, CON 등은 장치.
/// `\\`도 막아 같은 문서가 두 가지 경로로 열리지 않게 한다.
fn windows_name_ok(rel: &str) -> bool {
    !rel.chars().any(|c| c.is_control() || r#"<>:"|?*\"#.contains(c))
        && rel.split('/').all(|name| {
            let stem = name.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
            let numbered = stem.strip_prefix("COM").or(stem.strip_prefix("LPT")).is_some_and(|n| n.chars().count() == 1 && "123456789¹²³".contains(n));
            !name.ends_with(['.', ' ']) && !numbered && !["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        })
}

fn name_ok(rel: &str) -> bool {
    !cfg!(windows) || windows_name_ok(rel)
}

pub fn resolve(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let path = Path::new(rel);
    let only_normal = !rel.is_empty() && path.components().all(|c| matches!(c, Component::Normal(_)));
    let visible = path.file_name().is_some_and(|n| !n.to_string_lossy().starts_with('.'));
    let allowed_ext = DOC_EXTENSIONS.iter().any(|ext| rel.ends_with(ext));
    if only_normal && visible && allowed_ext && name_ok(rel) {
        Ok(root.join(path))
    } else {
        Err(format!("허용하지 않는 경로입니다: {rel}"))
    }
}

/// 운영체제의 오류를 무슨 일인지와 할 일로 바꾼다. 원래 문구는 찾아볼 때 쓰게 괄호에 남긴다. 앱이 쓴 문구(운영체제 번호가 없음)는 그대로 둔다.
pub(crate) fn explain(e: io::Error) -> String {
    use io::ErrorKind::*;
    let Some(code) = e.raw_os_error() else { return e.to_string() };
    let text = match e.kind() {
        StorageFull | QuotaExceeded => "디스크에 남은 공간이 없습니다. 파일을 지우거나 옮겨 공간을 비워 주세요",
        ReadOnlyFilesystem => "읽기 전용 디스크라 쓸 수 없습니다. 다른 디스크의 폴더로 옮겨 주세요",
        // 제어된 폴더 액세스가 막아도 Windows는 접근 거부로만 답한다. 드물게 파일이 없다고도 한다
        PermissionDenied if cfg!(windows) => "Windows가 접근을 막았습니다. 폴더의 권한을 확인하고, Windows 보안의 '제어된 폴더 액세스'를 켰다면 Daedalus를 허용해 주세요",
        NotFound if cfg!(windows) => "파일이나 폴더를 찾지 못했습니다. 옮기거나 지우지 않았다면 드라이브의 연결과 Windows 보안의 '제어된 폴더 액세스'를 확인해 주세요",
        // macOS의 개인정보 보호와 Finder의 잠금은 EPERM으로, 파일 권한은 EACCES로 답한다
        PermissionDenied if code == 1 => "macOS가 접근을 막았습니다. 파일이 잠겨 있지 않은지, 시스템 설정의 '개인정보 보호 및 보안 > 파일 및 폴더'에서 Daedalus를 허용했는지 확인해 주세요",
        PermissionDenied => "이 파일이나 폴더를 다룰 권한이 없습니다. Finder의 '정보 가져오기'에서 권한을 확인해 주세요",
        NotFound => "파일이나 폴더를 찾지 못했습니다. 옮기거나 지우지 않았는지 확인해 주세요",
        InvalidFilename => "이름이 너무 길거나 쓸 수 없는 글자가 있습니다. 이름을 바꿔 주세요",
        TimedOut | NotConnected | HostUnreachable | NetworkUnreachable | NetworkDown | StaleNetworkFileHandle | ConnectionReset => {
            "네트워크 드라이브와 연결이 끊겼습니다. 연결을 확인한 뒤 다시 해 주세요"
        }
        Deadlock => ONLINE_ONLY, // macOS는 내려받지 못한 iCloud 파일을 EDEADLK로 답한다
        _ if cfg!(windows) => match code {
            21 | 55 | 59 | 64 | 1167 => "디스크나 네트워크 드라이브와 연결이 끊겼습니다. 연결을 확인한 뒤 다시 해 주세요",
            32 | 33 => "다른 프로그램이 이 파일을 쓰고 있습니다. 그 프로그램에서 파일을 닫아 주세요",
            358..=398 | 404 | 426 => ONLINE_ONLY, // ERROR_CLOUD_FILE_*
            _ => DISK,
        },
        _ => DISK,
    };
    const ONLINE_ONLY: &str = "온라인에만 있는 파일을 내려받지 못했습니다. 인터넷 연결과 OneDrive나 iCloud Drive의 상태를 확인해 주세요";
    const DISK: &str = "디스크가 읽거나 쓰지 못했습니다. 디스크의 연결과 상태를 확인해 주세요";
    format!("{text} ({e})")
}

fn version_of(meta: &fs::Metadata) -> io::Result<String> {
    let modified = meta.modified()?.duration_since(UNIX_EPOCH).map_err(io::Error::other)?;
    Ok(format!("{}-{}", modified.as_nanos(), meta.len()))
}

fn disk_version(path: &Path) -> io::Result<Option<String>> {
    match fs::metadata(path) {
        Ok(meta) => version_of(&meta).map(Some),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

/// 파일의 바이트와 버전. 없으면 None.
pub(crate) fn read_bytes_at(root: &Path, rel: &str) -> Result<Option<(Vec<u8>, String)>, String> {
    let path = resolve(root, rel)?;
    reject_symlink_components(root, rel)?;
    match fs::File::open(&path) {
        Ok(file) => read_stable(file, rel, MAX_DOC_BYTES).map(Some),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(explain(e)),
    }
}

fn check_size(bytes: u64, max: u64) -> Result<(), String> {
    if bytes <= max {
        return Ok(());
    }
    Err(format!("문서가 너무 큽니다({}MB). {}MB까지 다룰 수 있으니 그림을 빼거나 문서를 나눠 주세요", bytes.div_ceil(MB), max / MB))
}

fn read_stable(mut file: fs::File, rel: &str, max: u64) -> Result<(Vec<u8>, String), String> {
    // 읽는 도중 파일이 바뀌면 "새 버전 + 옛 내용"이 되어 다음 저장이 그 수정을 덮는다. 앞뒤 버전이 같을 때만 믿는다.
    for _ in 0..3 {
        let meta = file.metadata().map_err(explain)?;
        check_size(meta.len(), max)?;
        let before = version_of(&meta).map_err(explain)?;
        let mut bytes = Vec::new();
        io::Seek::rewind(&mut file).map_err(explain)?;
        (&file).take(max + 1).read_to_end(&mut bytes).map_err(explain)?;
        check_size(bytes.len() as u64, max)?; // 읽는 동안 커졌다
        let after = version_of(&file.metadata().map_err(explain)?).map_err(explain)?;
        if before == after {
            return Ok((bytes, after));
        }
    }
    Err(format!("파일이 계속 바뀌고 있어 읽지 못했습니다: {rel}"))
}

/// 파일이 없을 때, 문서만 지워진 것인지 작업 폴더째 사라진 것인지 가린다. 빠진 디스크를 "지워졌다"로 답하면
/// 화면이 열린 문서를 모두 비우고, 거기에 다시 쓴 글이 디스크가 돌아온 뒤 원본을 덮을 수 있다.
fn ensure_root(root: &Path) -> Result<(), String> {
    let was_mount = mounts().contains(root);
    if root.is_dir() && (!was_mount || is_mount_point(root)) {
        return Ok(());
    }
    Err(format!("작업 폴더를 찾지 못했습니다. 외장 디스크나 네트워크 드라이브가 연결돼 있는지 확인해 주세요: {}", root.display()))
}

/// 볼륨이 붙은 자리를 그대로 연 작업 폴더들. 볼륨이 빠져도 빈 폴더로 남는 곳이 있다. 그대로 쓰면 새 글이 이 컴퓨터의 디스크에
/// 저장되고, 볼륨이 다시 붙으면 가려져 찾을 수 없다.
fn mounts() -> MutexGuard<'static, BTreeSet<PathBuf>> {
    static MOUNTS: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());
    MOUNTS.lock().unwrap_or_else(|e| e.into_inner())
}

/// 장치 번호는 다시 붙일 때마다 바뀔 수 있어 기억하지 않고, 상위 폴더와 다른 볼륨인지만 본다.
#[cfg(unix)]
fn is_mount_point(dir: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let device = |path: &Path| fs::metadata(path).map(|meta| meta.dev()).ok();
    dir.parent().and_then(device).zip(device(dir)).is_some_and(|(above, here)| above != here)
}
/// Windows는 드라이브가 빠지면 경로째 사라진다.
#[cfg(windows)]
fn is_mount_point(_: &Path) -> bool {
    false
}

pub fn read_doc_at(root: &Path, rel: &str) -> Result<Option<DocSnapshot>, String> {
    let Some((bytes, version)) = read_bytes_at(root, rel)? else { return Ok(None) };
    let mut text = String::from_utf8(bytes).map_err(|_| format!("UTF-8 텍스트 파일이 아닙니다: {rel}"))?;
    // BOM이 남으면 DBML 파서가 첫 줄에서 실패한다. 파일은 다음에 저장할 때 BOM 없이 바뀐다
    if text.starts_with('\u{feff}') {
        text.drain(..'\u{feff}'.len_utf8());
    }
    Ok(Some(DocSnapshot { text, version, read_only: is_read_only(&resolve(root, rel)?) }))
}

/// 열어 둔 작업 폴더의 문서. None은 문서만 지워졌을 때다.
fn read_open_doc_at(root: &Path, rel: &str) -> Result<Option<DocSnapshot>, String> {
    let doc = read_doc_at(root, rel)?;
    if doc.is_none() {
        ensure_root(root)?;
    }
    Ok(doc)
}

pub fn save_doc_at(root: &Path, rel: &str, content: impl AsRef<[u8]>, base_version: Option<&str>) -> Result<SaveResult, String> {
    let path = resolve(root, rel)?;
    check_size(content.as_ref().len() as u64, MAX_DOC_BYTES)?; // 저장하면 다시 열 수 없다
    reject_symlink_components(root, rel)?;
    let current = disk_version(&path).map_err(explain)?;
    if current.is_none() {
        ensure_root(root)?;
    }
    // 기준 버전과 디스크가 같을 때만 쓴다. 둘 다 None이면 새 파일을 만든다.
    if current.as_deref() != base_version {
        return Ok(SaveResult::Conflict { disk_version: current });
    }
    if current.is_some() && is_read_only(&path) {
        let unlock = if cfg!(windows) { "파일 속성에서 '읽기 전용'을 꺼 주세요" } else { "Finder의 '정보 가져오기'에서 잠금을 풀거나 쓰기 권한을 주세요" };
        return Err(format!("읽기 전용 파일입니다. {unlock}"));
    }
    // 쓰는 동안 다른 프로그램(MCP 서버 등)이 저장했을 수 있어 바꿔 넣기 직전에 다시 본다
    let unchanged = || Ok(disk_version(&path)?.as_deref() == base_version);
    Ok(match write_atomic(&path, content, unchanged).map_err(explain)? {
        Some(version) => SaveResult::Saved { version },
        None => SaveResult::Conflict { disk_version: disk_version(&path).map_err(explain)? },
    })
}

/// 쓰기를 막아 둔 파일인가. 저장은 새 파일을 바꿔 넣는 것이라, 따로 보지 않으면 그 표시를 지나친다.
#[cfg(unix)]
fn is_read_only(path: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(path) = std::ffi::CString::new(path.as_os_str().as_bytes()) else { return false };
    // 권한 비트만 보면 ACL과 Finder의 잠금, 읽기 전용 디스크를 놓친다
    // SAFETY: NUL로 끝나는 경로를 넘긴다
    let denied = unsafe { libc::access(path.as_ptr(), libc::W_OK) } != 0;
    denied && matches!(io::Error::last_os_error().kind(), io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem)
}
#[cfg(windows)]
fn is_read_only(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|meta| meta.permissions().readonly())
}

/// 같은 폴더의 임시 파일에 쓰고 fsync한 뒤 rename한다. 쓰는 도중 죽어도 원본은 이전 내용 그대로다.
/// 돌려주는 버전은 임시 파일을 닫은 뒤, rename하기 전에 읽는다. Windows는 핸들을 닫을 때 수정 시각을 확정하고, rename은 수정 시각을 바꾸지 않는다.
/// `may_replace`는 rename 직전마다 부른다. false면 원본을 그대로 두고 None을 돌려준다.
pub(crate) fn write_atomic(path: &Path, content: impl AsRef<[u8]>, may_replace: impl Fn() -> io::Result<bool>) -> io::Result<Option<String>> {
    write_atomic_with(path, content.as_ref(), may_replace, fs::File::sync_all)
}

/// 작업 폴더 밖에 내보낸다. 있던 파일은 다 쓴 뒤에 바꿔 넣어, 디스크가 차도 옛 내용이 남는다.
pub(crate) fn write_export(path: &Path, content: &[u8]) -> io::Result<()> {
    let path = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()); // 링크를 골랐으면 가리키는 파일을 바꾼다
    if is_read_only(&path) {
        return Err(io::Error::other("읽기 전용 파일입니다. 다른 이름으로 저장해 주세요"));
    }
    write_atomic(&path, content, || Ok(true)).map(drop)
}

/// `full_sync`은 실패를 흉내 내는 시험만 바꾼다.
fn write_atomic_with(
    path: &Path,
    content: &[u8],
    may_replace: impl Fn() -> io::Result<bool>,
    full_sync: impl Fn(&fs::File) -> io::Result<()>,
) -> io::Result<Option<String>> {
    let dir = path.parent().expect("resolve가 만든 경로에는 부모 폴더가 있다");
    let name = path.file_name().expect("resolve가 파일 이름을 확인했다").to_string_lossy();
    let tmp = dir.join(format!(".~{name}.{}.tmp", std::process::id())); // OneDrive와 Dropbox가 올리지 않는 모양이다
    let written = (|| {
        #[cfg(target_os = "macos")]
        ensure_replaceable(path)?;
        // 남아 있던 임시 파일을 지우고 새로 만든다. 그 자리의 링크를 따라 작업 폴더 밖 파일을 쓰지 않는다
        match fs::remove_file(&tmp) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        let mut file = fs::File::create_new(&tmp)?;
        // 내용보다 먼저 옮긴다. 남에게 막아 둔 문서가 임시 파일로 잠깐 열리지 않는다
        #[cfg(unix)]
        keep_metadata(path, &file)?;
        file.write_all(content)?;
        flush(&file, &full_sync)?;
        drop(file);
        let version = version_of(&fs::metadata(&tmp)?)?;
        let _lock = ReplaceLock::take(path);
        Ok(replace(&tmp, path, may_replace)?.then_some(version))
    })();
    match written {
        Ok(None) => {
            let _ = fs::remove_file(&tmp);
            Ok(None)
        }
        Ok(version) => {
            // rename이 끝난 뒤의 폴더 fsync 실패는 저장 실패로 돌려주지 않는다.
            // 실패로 돌려주면 디스크는 바뀌었는데 앱은 옛 버전을 들고 있어 다음 저장이 스스로와 충돌한다.
            // Windows는 폴더를 파일처럼 열어 fsync할 수 없다.
            #[cfg(unix)]
            match fs::File::open(dir).and_then(|d| flush(&d, &full_sync)) {
                Err(e) if !sync_unsupported(&e) => crate::log::warn(&format!("폴더 fsync 실패(저장은 완료): {e}")),
                _ => {}
            }
            Ok(version)
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// 지우기를 막아 둔 파일은 바꿔 넣을 수도 없다. 그 표시(ACL)가 임시 파일에 옮겨 붙으면 임시 파일도 지우지 못해,
/// 나중에 막은 것을 풀어도 저장하지 못한다. 그래서 임시 파일을 만들기 전에 rename과 같은 검사를 커널에 묻는다.
#[cfg(target_os = "macos")]
fn ensure_replaceable(path: &Path) -> io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    const DELETE_OK: std::ffi::c_int = 1 << 12; // sys/unistd.h의 _DELETE_OK
    let path = std::ffi::CString::new(path.as_os_str().as_bytes())?;
    // SAFETY: NUL로 끝나는 경로를 넘긴다
    let denied = unsafe { libc::access(path.as_ptr(), DELETE_OK) } != 0;
    let e = io::Error::last_os_error();
    if denied && e.kind() == io::ErrorKind::PermissionDenied { Err(e) } else { Ok(()) } // 새 파일이면 NotFound다
}

/// 사용자가 파일에 붙여 둔 것(권한, 그룹, ACL, Finder 태그 같은 확장 속성, 만든 시각)을 바꿔 넣을 새 파일로 옮긴다.
/// 권한 말고는 받지 않는 볼륨이 있어 실패해도 저장한다.
#[cfg(unix)]
fn keep_metadata(from: &Path, to: &fs::File) -> io::Result<()> {
    use std::os::unix::fs::MetadataExt;
    let Ok(meta) = fs::metadata(from) else { return Ok(()) }; // 새 파일
    let _ = std::os::unix::fs::fchown(to, None, Some(meta.gid()));
    to.set_permissions(meta.permissions())?;
    #[cfg(target_os = "macos")]
    if let Ok(source) = fs::File::open(from) {
        use std::ffi::{c_int, c_void};
        use std::os::{fd::AsRawFd, macos::fs::FileTimesExt};
        unsafe extern "C" {
            fn acl_get_fd(fd: c_int) -> *mut c_void;
            fn acl_init(count: c_int) -> *mut c_void;
            fn acl_set_fd(fd: c_int, acl: *mut c_void) -> c_int;
            fn acl_free(acl: *mut c_void) -> c_int;
        }
        // COPYFILE_METADATA는 옛 수정 시각까지 옮기고, 만든 시각은 수정 시각으로 바꾼다
        let _ = meta.created().and_then(|created| to.set_times(fs::FileTimes::new().set_created(created)));
        let (from, to) = (source.as_raw_fd(), to.as_raw_fd());
        let quarantine = c"com.apple.quarantine".as_ptr();
        let mut mark = [0u8; 1024];
        // SAFETY: 열려 있는 파일의 번호와 이 버퍼의 크기만 넘기고, 받은 ACL은 여기서 푼다
        unsafe {
            libc::fcopyfile(from, to, std::ptr::null_mut(), libc::COPYFILE_XATTR);
            // copyfile은 격리 표시를 새로 적어 내려받은 앱과 시각을 잃는다
            let size = libc::fgetxattr(from, quarantine, mark.as_mut_ptr().cast(), mark.len(), 0, 0);
            if size > 0 {
                libc::fsetxattr(to, quarantine, mark.as_ptr().cast(), size as usize, 0, 0);
            }
            // COPYFILE_ACL은 폴더에서 물려받는 항목을 섞어, 남에게 막아 둔 문서를 열 수 있다. ACL이 없던 파일은 빈 것으로 맞춘다
            let kept = acl_get_fd(from);
            let acl = if kept.is_null() { acl_init(0) } else { kept };
            acl_set_fd(to, acl);
            acl_free(acl);
        }
    }
    Ok(())
}

/// 디스크까지 내려 쓴다. macOS의 `sync_all`은 F_FULLFSYNC만 부르는데 SMB나 WebDAV 볼륨은 그것을 모른다. 그때만 fsync로 대신한다.
/// 공간 부족이나 입출력 오류에서 대신하면 쓰지 못한 내용을 썼다고 답하게 된다.
fn flush(file: &fs::File, full_sync: impl Fn(&fs::File) -> io::Result<()>) -> io::Result<()> {
    let synced = full_sync(file);
    #[cfg(unix)]
    if synced.as_ref().is_err_and(sync_unsupported) {
        // SAFETY: 열려 있는 파일의 번호만 넘긴다
        let code = unsafe { libc::fsync(std::os::fd::AsRawFd::as_raw_fd(file)) };
        return if code == 0 { Ok(()) } else { Err(io::Error::last_os_error()) };
    }
    synced
}

/// macOS 커널이 F_BARRIERFSYNC를 모르는 볼륨을 가릴 때 보는 오류와 같다(XNU의 kern_descrip.c).
#[cfg(unix)]
fn sync_unsupported(e: &io::Error) -> bool {
    matches!(e.raw_os_error(), Some(libc::ENOTSUP | libc::EOPNOTSUPP | libc::ENOTTY | libc::EINVAL))
}

/// 앱과 MCP 서버가 "그대로인지 확인하고 바꿔 넣기" 사이에 서로 끼어들지 않게 둘이 같은 이름으로 만드는 파일(mcp/server.mjs의 lockReplace).
/// 없으면 둘 다 저장했다고 답하고 한쪽 내용이 사라진다. 바꿔 넣는 잠깐만 쥐므로 2초가 지나도 있으면 죽은 프로세스가 남긴 것으로 보고 치운다.
/// shortcut: 셋이 함께 기다리다 남은 것을 치우면 남의 새 잠금을 지울 수 있다. 쓰는 프로그램이 늘면 운영체제의 파일 잠금을 쓴다
struct ReplaceLock(PathBuf);
impl ReplaceLock {
    /// 만들지 못하면 None이고, 저장은 잠금 없이 이어 간다.
    fn take(path: &Path) -> Option<Self> {
        let lock = path.with_file_name(format!(".~{}.lock", path.file_name()?.to_string_lossy()));
        let started = std::time::Instant::now();
        loop {
            match fs::File::create_new(&lock) {
                Ok(_) => return Some(Self(lock)),
                // Windows는 지우는 중인 파일의 자리에 만들면 접근 거부로 답한다
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists || (cfg!(windows) && e.kind() == io::ErrorKind::PermissionDenied) => {
                    if started.elapsed() > std::time::Duration::from_secs(2) {
                        fs::remove_file(&lock).ok()?;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(5));
                }
                Err(_) => return None,
            }
        }
    }
}
impl Drop for ReplaceLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Windows에서는 백신이나 동기화 프로그램이 방금 쓴 파일을 잠깐 열고 있으면 rename이 거절된다. 짧게 다시 해 본다.
/// 기다리는 사이 원본이 바뀔 수 있어 시도마다 `may_replace`를 먼저 부른다.
fn replace(from: &Path, to: &Path, may_replace: impl Fn() -> io::Result<bool>) -> io::Result<bool> {
    const SHARING_VIOLATION: i32 = 32;
    let mut tries = if cfg!(windows) { 5 } else { 0 };
    loop {
        if !may_replace()? {
            return Ok(false);
        }
        match fs::rename(from, to) {
            Err(e) if tries > 0 && (e.kind() == io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(SHARING_VIOLATION)) => {
                tries -= 1;
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            done => return done.map(|()| true),
        }
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Listing {
    pub docs: Vec<DocEntry>,
    /// 하위 어딘가에 문서가 있는 폴더와 빈 폴더(점으로 시작하지 않는 항목이 없음)만. 코드 저장소의 폴더로 트리가 차지 않게 한다.
    pub folders: Vec<String>,
    /// 권한이 없는 등으로 읽지 못한 폴더. 말없이 빼면 문서가 지워진 것처럼 보인다.
    pub skipped: Vec<String>,
}

fn doc_kind(name: &str) -> Option<DocKind> {
    if name.ends_with(".dbml") {
        Some(DocKind::Erd)
    } else if name.ends_with(".excalidraw") {
        Some(DocKind::Board)
    } else if name.ends_with(".drawio") {
        Some(DocKind::Drawio)
    } else {
        None
    }
}

/// 강제 종료로 남은 우리 파일의 이름인가. `.~문서.<pid>.tmp`, `.~문서.lock`, 0.1.6까지의 `.문서.daedalus-tmp`다.
fn is_leftover(name: &str) -> bool {
    let temp = |n: &'_ str| n.strip_suffix(".tmp")?.rsplit_once('.').filter(|(_, pid)| !pid.is_empty() && pid.bytes().all(|b| b.is_ascii_digit())).map(|(doc, _)| doc.len());
    let doc = match name.strip_prefix(".~") {
        Some(n) => temp(n).map(|end| &n[..end]).or_else(|| n.strip_suffix(".lock")),
        None => name.strip_prefix('.').and_then(|n| n.strip_suffix(".daedalus-tmp")),
    };
    doc.is_some_and(|doc| doc_kind(doc.strip_suffix(LAYOUT).unwrap_or(doc)).is_some())
}

/// 하루가 지난 것만 지운다. 지금 저장하고 있는 것을 건드리지 않는다.
fn sweep_leftover(entry: &fs::DirEntry) {
    let old = |meta: fs::Metadata| meta.is_file() && meta.modified().is_ok_and(|at| at.elapsed().is_ok_and(|age| age > std::time::Duration::from_secs(24 * 60 * 60)));
    if is_leftover(&entry.file_name().to_string_lossy()) && entry.metadata().is_ok_and(old) {
        let _ = fs::remove_file(entry.path());
    }
}

/// 내용이 이 컴퓨터에 없고 읽을 때 내려받는 파일인가. 메타데이터만 보므로 내려받지 않는다.
fn is_online_only(meta: &fs::Metadata) -> bool {
    #[cfg(target_os = "macos")]
    return std::os::macos::fs::MetadataExt::st_flags(meta) & 0x4000_0000 != 0; // SF_DATALESS
    #[cfg(windows)]
    return std::os::windows::fs::MetadataExt::file_attributes(meta) & (0x0040_0000 | 0x0004_0000 | 0x1000) != 0; // RECALL_ON_DATA_ACCESS, RECALL_ON_OPEN, OFFLINE
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = meta;
        false
    }
}

pub fn list_docs_at(root: &Path, max_depth: usize) -> io::Result<Listing> {
    /// 돌려주는 값: (하위에 문서가 있음, 점으로 시작하지 않는 항목이 있음, 목록에 넣은 하위 폴더가 있음)
    fn walk(root: &Path, dir: &Path, depth: usize, max_depth: usize, out: &mut Listing) -> io::Result<(bool, bool, bool)> {
        let (mut has_docs, mut has_visible, mut has_listed) = (false, false, false);
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                sweep_leftover(&entry);
                continue;
            }
            has_visible = true;
            let file_type = entry.file_type()?;
            if file_type.is_symlink() {
                continue;
            }
            let rel = || rel_text(entry.path().strip_prefix(root).expect("root 아래를 훑는다"));
            if file_type.is_dir() {
                if depth < max_depth && !SKIP_DIRS.contains(&name.as_str()) {
                    // 읽을 수 없거나 훑는 사이 사라진 폴더 하나 때문에 목록 전체를 잃지 않는다
                    let (sub_docs, sub_visible, sub_listed) = match walk(root, &entry.path(), depth + 1, max_depth, out) {
                        Ok(found) => found,
                        Err(e) => {
                            if e.kind() != io::ErrorKind::NotFound {
                                out.skipped.push(rel());
                            }
                            continue;
                        }
                    };
                    // 빈 폴더를 품은 폴더도 넣는다. 그래야 그 폴더를 골라 새 문서를 만들 수 있다.
                    if sub_docs || !sub_visible || sub_listed {
                        out.folders.push(rel());
                        has_listed = true;
                    }
                    has_docs |= sub_docs;
                }
                continue;
            }
            if let Some(kind) = doc_kind(&name) {
                out.docs.push(DocEntry { path: rel(), kind, online_only: entry.metadata().is_ok_and(|meta| is_online_only(&meta)) });
                has_docs = true;
            }
        }
        Ok((has_docs, has_visible, has_listed))
    }
    let mut listing = Listing { docs: Vec::new(), folders: Vec::new(), skipped: Vec::new() };
    walk(root, root, 0, max_depth, &mut listing)?;
    listing.docs.sort_by(|a, b| a.path.cmp(&b.path));
    listing.folders.sort();
    listing.skipped.sort();
    Ok(listing)
}

// ---- 파일 관리 (DESIGN 26.1) ----

/// 폴더 경로: 빈 경로, `..`·절대 경로, 점으로 시작하는 구성요소, `node_modules`를 거부한다. 그래서 작업 폴더 자체와 `.git`은 다룰 수 없다.
fn resolve_folder(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let path = Path::new(rel);
    let ok = !rel.is_empty()
        && path.components().all(|c| match c {
            Component::Normal(n) => {
                let n = n.to_string_lossy();
                !n.starts_with('.') && !SKIP_DIRS.contains(&n.as_ref())
            }
            _ => false,
        });
    if ok && name_ok(rel) { Ok(root.join(path)) } else { Err(format!("허용하지 않는 폴더 경로입니다: {rel}")) }
}

/// 문서 경로를 검사하고, 들어 있는 폴더도 폴더 규칙에 맞는지 본다.
fn resolve_moved_doc(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let path = resolve(root, rel)?;
    match Path::new(rel).parent().map(|p| p.to_string_lossy()) {
        Some(parent) if !parent.is_empty() => resolve_folder(root, &parent).map(|_| path),
        _ => Ok(path),
    }
}

/// 경로의 어느 구성요소도 링크가 아니어야 한다. 그래야 작업 폴더 밖을 읽거나 쓰지 않는다.
/// 문서 자체가 링크면 저장의 rename이 링크를 일반 파일로 바꿔 원본과 조용히 갈라지기도 한다.
fn reject_symlink_components(root: &Path, rel: &str) -> Result<(), String> {
    let mut cur = root.to_path_buf();
    for c in Path::new(rel).components() {
        cur.push(c);
        match fs::symlink_metadata(&cur) {
            Ok(meta) if meta.file_type().is_symlink() => return Err(format!("심볼릭 링크가 든 경로는 다루지 않습니다: {rel}")),
            Ok(_) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()), // 없는 부분부터는 링크일 수 없다
            Err(e) => return Err(explain(e)),
        }
    }
    Ok(())
}

fn existing(path: &Path) -> Result<Option<fs::Metadata>, String> {
    match fs::symlink_metadata(path) {
        Ok(meta) => Ok(Some(meta)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {}", path.display(), explain(e))),
    }
}

/// APFS는 대소문자와 한글 정규화(NFC/NFD)만, NTFS는 대소문자만 다른 이름을 같은 파일로 본다. 그런 이름 바꾸기는 대상이 "있음"이어도 허용한다.
#[cfg(unix)]
fn same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::symlink_metadata(a), fs::symlink_metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}
#[cfg(windows)]
fn same_file(a: &Path, b: &Path) -> bool {
    same_file::is_same_file(a, b).unwrap_or(false)
}

/// `target` 자리가 비어 있거나 `source`와 같은 파일이어야 한다.
fn ensure_free(target: &Path, source: &Path, shown: &str) -> Result<(), String> {
    if existing(target)?.is_none() || same_file(target, source) { Ok(()) } else { Err(format!("{shown} 파일이 이미 있습니다")) }
}

pub fn create_folder_at(root: &Path, rel: &str) -> Result<(), String> {
    let path = resolve_folder(root, rel)?;
    reject_symlink_components(root, rel)?;
    // create_dir는 한 단계만 만들고, 이미 있으면 실패한다.
    fs::create_dir(&path).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => format!("{rel} 폴더가 이미 있습니다"),
        io::ErrorKind::NotFound => format!("{rel}의 상위 폴더가 없습니다"),
        _ => explain(e),
    })
}

/// 문서 이름 바꾸기와 옮기기. ERD는 위치 파일을 함께 옮긴다. 파일 수정 시각이 그대로라 버전 문자열도 그대로다.
/// 확인과 rename 사이에 다른 프로그램이 같은 이름을 만들면 덮어쓴다. save_doc과 같은 1인용 허용이다.
pub fn move_doc_at(root: &Path, from: &str, to: &str) -> Result<(), String> {
    if from.ends_with(LAYOUT) || to.ends_with(LAYOUT) {
        return Err("위치 파일은 직접 옮기지 않습니다".into());
    }
    let src = resolve_moved_doc(root, from)?;
    let dst = resolve_moved_doc(root, to)?;
    let ext = |p: &str| DOC_EXTENSIONS.iter().find(|e| p.ends_with(*e)).copied();
    if ext(from) != ext(to) {
        return Err("확장자는 바꿀 수 없습니다".into());
    }
    if from == to {
        return Ok(());
    }
    reject_symlink_components(root, from)?;
    reject_symlink_components(root, to)?;
    existing(&src)?.filter(|m| m.is_file()).ok_or_else(|| format!("옮길 문서가 없습니다: {from}"))?;
    if !dst.parent().is_some_and(Path::is_dir) {
        return Err(format!("{to}가 들어갈 폴더가 없습니다"));
    }
    ensure_free(&dst, &src, to)?;

    // 함께 옮길 위치 파일. .dbml을 옮긴 뒤에는 실패해도 되돌릴 수 있는 일만 하도록 여기서 미리 정한다.
    let mut layout = None;
    if from.ends_with(".dbml") {
        let (src_layout, dst_layout) = (root.join(format!("{from}{LAYOUT}")), root.join(format!("{to}{LAYOUT}")));
        // 지운 ERD의 위치 파일(사이드바에 보이지 않음)이 대상 자리에 남아 있으면, 새 ERD가 그 배치를 물려받지 않게 거부한다.
        ensure_free(&dst_layout, &src_layout, &format!("{to}{LAYOUT}"))?;
        layout = existing(&src_layout)?.is_some().then_some((src_layout, dst_layout));
    }

    fs::rename(&src, &dst).map_err(explain)?;
    if let Some((src_layout, dst_layout)) = layout {
        if let Err(e) = fs::rename(&src_layout, &dst_layout).map_err(explain) {
            return Err(match fs::rename(&dst, &src) {
                Ok(()) => format!("위치 파일을 옮기지 못해 되돌렸습니다: {e}"),
                Err(back) => format!("위치 파일을 옮기지 못했고 되돌리지도 못했습니다({back}). 지금 {to}와 {from}{LAYOUT}에 있습니다: {e}"),
            });
        }
    }
    Ok(())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct FolderContents {
    pub docs: u32,
    pub others: u32,
    pub capped: bool,
}

const COUNT_CAP: u32 = 10_000;

/// 휴지통 확인 창에 쓸 개수. 숨은 파일도 세고 링크는 따라가지 않는다(링크 자체는 다른 파일로 센다).
pub fn folder_contents_at(root: &Path, rel: &str) -> Result<FolderContents, String> {
    fn count(dir: &Path, out: &mut FolderContents) -> io::Result<()> {
        for entry in fs::read_dir(dir)? {
            if out.docs + out.others >= COUNT_CAP {
                out.capped = true;
                return Ok(());
            }
            let entry = entry?;
            let file_type = entry.file_type()?;
            if file_type.is_dir() {
                count(&entry.path(), out)?;
            } else if file_type.is_file() && doc_kind(&entry.file_name().to_string_lossy()).is_some() {
                out.docs += 1;
            } else {
                out.others += 1;
            }
        }
        Ok(())
    }
    let path = resolve_folder(root, rel)?;
    reject_symlink_components(root, rel)?;
    let mut out = FolderContents { docs: 0, others: 0, capped: false };
    count(&path, &mut out).map_err(explain)?;
    Ok(out)
}

#[cfg(target_os = "macos")]
fn move_to_trash(path: &Path) -> Result<(), String> {
    use objc2_foundation::{NSFileManager, NSURL};
    let url = NSURL::from_file_path(path).ok_or_else(|| format!("경로를 URL로 바꾸지 못했습니다: {}", path.display()))?;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| e.localizedDescription().to_string())
}

#[cfg(windows)]
fn move_to_trash(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_SILENT, FOF_WANTNUKEWARNING, FO_DELETE, SHFILEOPSTRUCTW};
    // 이 함수는 `/`를 받지 않는다. components로 다시 모으면 `\`로 바뀐다. 목록의 끝은 NUL 두 개다
    let from: Vec<u16> = path.components().collect::<PathBuf>().as_os_str().encode_wide().chain([0, 0]).collect();
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        // 휴지통이 없는 곳(네트워크 드라이브 등)에서는 영구 삭제가 되므로 Windows가 먼저 묻게 한다(WANTNUKEWARNING)
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_WANTNUKEWARNING) as u16,
        ..Default::default()
    };
    // SAFETY: from은 호출이 끝날 때까지 살아 있고, 나머지 포인터는 비어 있다
    let code = unsafe { SHFileOperationW(&mut op) };
    if code == 0 && op.fAnyOperationsAborted == 0 { Ok(()) } else { Err(format!("휴지통으로 보내지 못했습니다(코드 {code:#x})")) }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn move_to_trash(_: &Path) -> Result<(), String> {
    Err("휴지통은 macOS와 Windows에서만 지원합니다".into())
}

/// 문서(ERD는 위치 파일까지) 또는 폴더를 휴지통으로 보낸다. 무엇인지는 디스크가 정한다.
pub fn trash_at(root: &Path, rel: &str) -> Result<(), String> {
    if rel.ends_with(LAYOUT) {
        return Err("위치 파일은 직접 지우지 않습니다".into());
    }
    let (doc, folder) = (resolve_moved_doc(root, rel), resolve_folder(root, rel));
    let path = doc.as_ref().or(folder.as_ref()).map_err(Clone::clone)?;
    reject_symlink_components(root, rel)?;
    let meta = existing(path)?.ok_or_else(|| format!("이미 없습니다: {rel}"))?;
    if meta.is_dir() {
        return move_to_trash(&folder?);
    }
    move_to_trash(&doc?)?;
    let layout = root.join(format!("{rel}{LAYOUT}"));
    if rel.ends_with(".dbml") && existing(&layout)?.is_some() {
        // .dbml은 이미 휴지통에 있어 되돌릴 수 있다. 남은 위치 파일 이름을 알려 준다.
        move_to_trash(&layout).map_err(|e| format!("{rel}은 휴지통으로 보냈지만 위치 파일 {rel}{LAYOUT}은 남았습니다: {e}"))?;
    }
    Ok(())
}

pub fn to_workspace(root: &Path) -> Workspace {
    Workspace {
        root: root.to_string_lossy().into_owned(),
        name: root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
    }
}

// ---- 마지막 작업 폴더 기억 ----

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("settings.json"))
}

pub fn remember_workspace(app: &AppHandle, root: &Path) -> Result<(), String> {
    remember_at(&settings_path(app)?, root)
}

fn remember_at(path: &Path, root: &Path) -> Result<(), String> {
    fs::create_dir_all(path.parent().expect("설정 파일에는 부모 폴더가 있다")).map_err(explain)?;
    let mut settings = read_settings(path);
    settings.insert("lastWorkspace".into(), root.to_string_lossy().into());
    settings.insert("lastWorkspaceIsMount".into(), is_mount_point(root).into());
    write_atomic(path, serde_json::Value::from(settings).to_string(), || Ok(true)).map(drop).map_err(explain)
}

/// 없거나 깨진 파일은 빈 설정으로 본다.
fn read_settings(path: &Path) -> serde_json::Map<String, serde_json::Value> {
    fs::read_to_string(path).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
}

fn remembered_at(path: &Path) -> Option<PathBuf> {
    let settings = read_settings(path);
    let root = PathBuf::from(settings.get("lastWorkspace")?.as_str()?);
    if settings.get("lastWorkspaceIsMount").is_some_and(|mount| mount == true) {
        mounts().insert(root.clone()); // 앱을 끈 사이 볼륨이 빠졌으면 ensure_root가 알아본다
    }
    Some(root)
}

fn lock(root: &Mutex<Option<PathBuf>>) -> Result<MutexGuard<'_, Option<PathBuf>>, String> {
    root.lock().map_err(|_| "작업 폴더 상태가 손상되었습니다".to_string())
}

/// 돌려받은 것을 쥐고 있는 동안 다른 저장·옮기기·휴지통이 기다린다.
pub(crate) fn open_root(state: &WorkspaceState) -> Result<MutexGuard<'_, Option<PathBuf>>, String> {
    lock(&state.saving)
}

/// 읽기와 목록은 저장의 잠금을 쥐지 않는다. 큰 폴더를 훑는 동안 저장이 밀리지 않게 하기 위해서다.
/// 저장이 rename으로 끝나므로 잠금 없이 읽어도 반쯤 쓴 파일을 보지 않는다.
pub(crate) fn current_root(state: &WorkspaceState) -> Result<PathBuf, String> {
    lock(&state.root)?.clone().ok_or_else(|| "작업 폴더가 열려 있지 않습니다".to_string())
}

/// 옛 폴더에 하던 저장이 끝난 뒤에 바꾼다.
pub(crate) fn set_root(state: &WorkspaceState, root: PathBuf) -> Result<(), String> {
    if is_mount_point(&root) {
        mounts().insert(root.clone());
    } else {
        mounts().remove(&root);
    }
    *lock(&state.saving)? = Some(root.clone());
    *lock(&state.root)? = Some(root);
    Ok(())
}

// ---- 명령 ----
// 파일 입출력이 메인 스레드를 막지 않도록 async 명령으로 둔다.

/// 오래 기다릴 수 있는 디스크 일은 따로 둔 스레드에서 한다 (DESIGN 31.1). 명령을 처리하는 스레드는 CPU 수만큼이라,
/// 끊긴 네트워크 드라이브의 문서를 몇 개만 다시 읽어도 모두 붙잡혀 로컬 디스크에 복구본을 쓰는 일까지 멈춘다.
pub(crate) async fn on_disk<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn restore_workspace(app: AppHandle) -> Result<Option<Workspace>, String> {
    on_disk(move || {
        let Some(root) = remembered_at(&settings_path(&app)?) else { return Ok(None) };
        ensure_root(&root)?;
        let workspace = to_workspace(&root);
        set_root(&app.state::<WorkspaceState>(), root)?;
        Ok(Some(workspace))
    })
    .await
}

#[tauri::command]
pub async fn list_docs(state: State<'_, WorkspaceState>, max_depth: usize) -> Result<Listing, String> {
    let root = current_root(&state)?;
    on_disk(move || {
        ensure_root(&root)?;
        list_docs_at(&root, max_depth.min(MAX_DEPTH)).map_err(explain)
    })
    .await
}

#[tauri::command]
pub async fn create_folder(state: State<'_, WorkspaceState>, path: String) -> Result<(), String> {
    let root = current_root(&state)?;
    on_disk(move || {
        ensure_root(&root)?;
        create_folder_at(&root, &path)
    })
    .await
}

#[tauri::command]
pub async fn folder_contents(state: State<'_, WorkspaceState>, path: String) -> Result<FolderContents, String> {
    let root = current_root(&state)?;
    on_disk(move || folder_contents_at(&root, &path)).await
}

/// 옮기기와 휴지통은 저장과 같은 잠금을 쥐어, 앱 안의 저장과 줄을 세운다.
#[tauri::command]
pub async fn move_doc(app: AppHandle, from: String, to: String) -> Result<(), String> {
    on_disk(move || {
        let state = app.state::<WorkspaceState>();
        let guard = open_root(&state)?;
        let root = guard.as_ref().ok_or("작업 폴더가 열려 있지 않습니다")?;
        move_doc_at(root, &from, &to)?;
        crate::history::after_move(&app, root, &from, &to);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn trash(app: AppHandle, path: String) -> Result<(), String> {
    on_disk(move || {
        let state = app.state::<WorkspaceState>();
        let guard = open_root(&state)?;
        trash_at(guard.as_ref().ok_or("작업 폴더가 열려 있지 않습니다")?, &path)
    })
    .await
}

#[tauri::command]
pub async fn read_doc(state: State<'_, WorkspaceState>, path: String) -> Result<Option<DocSnapshot>, String> {
    let root = current_root(&state)?;
    on_disk(move || read_open_doc_at(&root, &path)).await
}

#[tauri::command]
pub async fn save_doc(
    app: AppHandle,
    path: String,
    text: String,
    base_version: Option<String>,
    root: Option<String>, // 이 작업 폴더일 때만 저장한다. 오래 걸린 일이 그 사이 연 다른 폴더를 고치지 않게
    replacing: Option<bool>, // 충돌에서 내 내용으로 덮는다
) -> Result<Saved, String> {
    on_disk(move || {
        let state = app.state::<WorkspaceState>();
        let guard = open_root(&state)?;
        let current = guard.as_ref().ok_or("작업 폴더가 열려 있지 않습니다")?;
        if root.is_some_and(|root| root != current.to_string_lossy()) {
            return Err("작업 폴더가 바뀌어 저장하지 않았습니다".into());
        }
        let history_error = crate::history::before_save(&app, current, &path, text.len(), replacing == Some(true))?;
        let result = save_doc_at(current, &path, &text, base_version.as_deref())?;
        Ok(Saved { result, history_error })
    })
    .await
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// 테스트가 끝나면 스스로 지워지는 임시 작업 폴더.
    pub(crate) struct TempRoot(PathBuf);
    impl std::ops::Deref for TempRoot {
        type Target = Path;
        fn deref(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for TempRoot {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    pub(crate) fn temp_root() -> TempRoot {
        static N: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!("daedalus-test-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
        fs::create_dir_all(&dir).unwrap();
        TempRoot(dir)
    }

    /// 시험 하나를 자식 프로세스로 다시 돌린다. 환경 변수나 강제 종료처럼 프로세스째 달라야 하는 것을 볼 때 쓴다.
    pub(crate) fn run_again(test: &str, with: impl FnOnce(&mut std::process::Command) -> &mut std::process::Command) {
        let mut child = std::process::Command::new(std::env::current_exe().unwrap());
        let out = with(child.args([test, "--exact", "--nocapture"])).output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.contains("test result: ok. 1 passed"), "{text}{}", String::from_utf8_lossy(&out.stderr));
    }

    fn saved_version(r: SaveResult) -> String {
        match r {
            SaveResult::Saved { version } => version,
            other => panic!("저장되어야 하는데 {other:?}"),
        }
    }

    #[test]
    fn resolve_rejects_paths_outside_workspace_or_unknown_types() {
        let root = Path::new("/ws");
        for bad in ["", "../x.dbml", "a/../../x.dbml", "/etc/x.dbml", "./x.dbml", "x.txt", "x.json", ".hidden.dbml", ".dbml", "a/.x.excalidraw", "x.drawio.svg", "x.drawio.png"] {
            assert!(resolve(root, bad).is_err(), "거부해야 함: {bad}");
        }
        assert_eq!(resolve(root, "sub/orders.dbml").unwrap(), root.join("sub/orders.dbml"));
        assert!(resolve(root, "orders.dbml.layout.json").is_ok());
        assert!(resolve(root, "flow.excalidraw").is_ok());
        assert!(resolve(root, "net/infra.drawio").is_ok());
    }

    #[test]
    fn windows_rejects_names_that_mean_another_file() {
        for bad in ["a:b.dbml", "sub\\a.dbml", "a?.dbml", "dir./a.dbml", "dir /a.dbml", "con.dbml", "sub/NUL.dbml", "Com1.x.dbml", "LPT²", "a\n.dbml"] {
            assert!(!windows_name_ok(bad), "거부해야 함: {bad:?}");
        }
        for good in ["주문.dbml", "sub/a b.dbml", "console.dbml", "com.dbml", "com10.dbml", "a.dbml.layout.json"] {
            assert!(windows_name_ok(good), "허용해야 함: {good:?}");
        }
    }

    #[test]
    fn create_then_update_with_matching_version() {
        let root = temp_root();
        let v1 = saved_version(save_doc_at(&root, "a.dbml", "Table a {}", None).unwrap());
        assert_eq!(read_doc_at(&root, "a.dbml").unwrap(), Some(DocSnapshot { text: "Table a {}".into(), version: v1.clone(), read_only: false }));
        let v2 = saved_version(save_doc_at(&root, "a.dbml", "Table b {}", Some(&v1)).unwrap());
        assert_ne!(v1, v2);
        assert_eq!(read_doc_at(&root, "a.dbml").unwrap().unwrap().text, "Table b {}");
    }

    #[test]
    fn bom_is_dropped_on_read_and_file_is_untouched() {
        let root = temp_root();
        fs::write(root.join("a.dbml"), "\u{feff}Table a {}").unwrap();
        let doc = read_doc_at(&root, "a.dbml").unwrap().unwrap();
        assert_eq!(doc.text, "Table a {}");
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "\u{feff}Table a {}");
        saved_version(save_doc_at(&root, "a.dbml", "Table b {}", Some(&doc.version)).unwrap());
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "Table b {}");
    }

    #[test]
    fn stale_version_is_conflict_and_disk_is_untouched() {
        let root = temp_root();
        let v1 = saved_version(save_doc_at(&root, "a.dbml", "mine", None).unwrap());
        // 앱 밖에서 수정
        std::thread::sleep(std::time::Duration::from_millis(5));
        fs::write(root.join("a.dbml"), "theirs, longer").unwrap();
        let disk = read_doc_at(&root, "a.dbml").unwrap().unwrap();
        assert_eq!(save_doc_at(&root, "a.dbml", "mine v2", Some(&v1)).unwrap(), SaveResult::Conflict { disk_version: Some(disk.version) });
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "theirs, longer");
    }

    #[test]
    fn creating_over_existing_file_is_conflict() {
        let root = temp_root();
        fs::write(root.join("a.dbml"), "existing").unwrap();
        assert!(matches!(save_doc_at(&root, "a.dbml", "new", None).unwrap(), SaveResult::Conflict { disk_version: Some(_) }));
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "existing");
    }

    #[test]
    fn deleted_file_is_conflict_without_disk_version() {
        let root = temp_root();
        let v1 = saved_version(save_doc_at(&root, "a.dbml", "x", None).unwrap());
        fs::remove_file(root.join("a.dbml")).unwrap();
        assert_eq!(save_doc_at(&root, "a.dbml", "y", Some(&v1)).unwrap(), SaveResult::Conflict { disk_version: None });
        assert!(!root.join("a.dbml").exists());
    }

    #[test]
    fn a_change_made_while_writing_is_not_overwritten() {
        let root = temp_root();
        let path = root.join("a.dbml");
        fs::write(&path, "old").unwrap();
        let other_program_saves = || fs::write(&path, "theirs").map(|()| false);
        assert_eq!(write_atomic(&path, "mine", other_program_saves).unwrap(), None);
        assert_eq!(fs::read_to_string(&path).unwrap(), "theirs");
        assert_eq!(names(&root), vec!["a.dbml"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_volume_without_full_sync_still_saves_but_real_failures_do_not() {
        let root = temp_root();
        let path = root.join("a.dbml");
        let fail = |code| move |_: &fs::File| Err(io::Error::from_raw_os_error(code));
        for (i, code) in [libc::ENOTSUP, libc::ENOTTY].into_iter().enumerate() {
            let text = format!("saved {i}");
            assert!(write_atomic_with(&path, text.as_bytes(), || Ok(true), fail(code)).unwrap().is_some());
            assert_eq!(fs::read_to_string(&path).unwrap(), text);
        }
        for code in [libc::ENOSPC, libc::EIO] {
            assert_eq!(write_atomic_with(&path, b"lost", || Ok(true), fail(code)).unwrap_err().raw_os_error(), Some(code));
            assert_eq!(fs::read_to_string(&path).unwrap(), "saved 1");
        }
        assert_eq!(names(&root), vec!["a.dbml"]);
    }

    #[test]
    fn save_leaves_no_temp_file() {
        let root = temp_root();
        saved_version(save_doc_at(&root, "a.excalidraw", "{}", None).unwrap());
        let names: Vec<String> = root.read_dir().unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert_eq!(names, vec!["a.excalidraw".to_string()]);
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_docs_are_not_listed_read_or_replaced() {
        let root = temp_root();
        let outside = temp_root();
        fs::write(outside.join("real.dbml"), "original").unwrap();
        std::os::unix::fs::symlink(outside.join("real.dbml"), root.join("link.dbml")).unwrap();
        assert_eq!(list_docs_at(&root, MAX_DEPTH).unwrap().docs, vec![]);
        assert!(read_doc_at(&root, "link.dbml").is_err());
        assert!(save_doc_at(&root, "link.dbml", "x", None).is_err());
        assert!(fs::symlink_metadata(root.join("link.dbml")).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(outside.join("real.dbml")).unwrap(), "original");
    }

    #[cfg(unix)]
    #[test]
    fn read_and_save_never_leave_the_workspace_through_links() {
        let root = temp_root();
        let outside = temp_root();
        write(&outside, "real.dbml", "original");
        std::os::unix::fs::symlink(outside.join(""), root.join("dir")).unwrap();
        std::os::unix::fs::symlink(outside.join("real.dbml"), root.join(tmp_for_a())).unwrap();
        assert!(read_doc_at(&root, "dir/real.dbml").is_err());
        assert!(save_doc_at(&root, "dir/new.dbml", "x", None).is_err());
        assert!(!outside.join("new.dbml").exists());
        saved_version(save_doc_at(&root, "a.dbml", "x", None).unwrap());
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "x");
        assert!(!fs::symlink_metadata(root.join("a.dbml")).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_to_string(outside.join("real.dbml")).unwrap(), "original");
    }

    #[cfg(unix)]
    #[test]
    fn save_keeps_file_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let root = temp_root();
        let v1 = saved_version(save_doc_at(&root, "a.dbml", "x", None).unwrap());
        fs::set_permissions(root.join("a.dbml"), fs::Permissions::from_mode(0o600)).unwrap();
        saved_version(save_doc_at(&root, "a.dbml", "y", Some(&v1)).unwrap());
        assert_eq!(fs::metadata(root.join("a.dbml")).unwrap().permissions().mode() & 0o777, 0o600);
    }

    #[test]
    fn os_errors_say_what_happened_and_what_to_do_and_keep_the_original_text() {
        #[cfg(unix)]
        let cases = [(libc::ENOSPC, "공간을 비워"), (libc::EROFS, "읽기 전용 디스크"), (libc::EACCES, "권한"), (libc::EPERM, "개인정보 보호"), (libc::ENOTCONN, "네트워크"), (libc::EIO, "디스크")];
        #[cfg(windows)]
        let cases = [(112, "공간을 비워"), (19, "읽기 전용 디스크"), (5, "제어된 폴더 액세스"), (64, "네트워크"), (32, "다른 프로그램"), (389, "OneDrive")];
        for (code, todo) in cases {
            let text = explain(io::Error::from_raw_os_error(code));
            assert!(text.contains(todo) && text.contains(&format!("(os error {code})")), "{text}");
            assert!(!text.ends_with('.'), "화면이 뒤에 문장을 잇는다: {text}");
        }
        assert_eq!(explain(io::Error::other("앱이 쓴 문구")), "앱이 쓴 문구");
    }

    /// 저장은 파일을 새로 만들어 바꿔 넣는다. 그래도 사용자가 파일에 붙여 둔 것은 그대로여야 한다.
    #[cfg(target_os = "macos")]
    #[test]
    fn save_keeps_tags_attributes_acl_group_and_creation_date() {
        use std::os::unix::fs::MetadataExt;
        let root = temp_root();
        write(&root, "a.dbml", "old");
        let path = root.join("a.dbml");
        let run = |program: &str, args: &[&str], path: &Path| {
            let out = std::process::Command::new(program).args(args).arg(path).output().unwrap();
            assert!(out.status.success(), "{program} {args:?}: {}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8(out.stdout).unwrap()
        };
        run("xattr", &["-w", "com.apple.metadata:_kMDItemUserTags", "(\"중요\\n6\")"], &path);
        run("xattr", &["-w", "com.example.owner", "dba"], &path);
        run("xattr", &["-w", "com.apple.quarantine", "0083;5f000000;Safari;5B5F8E0A-0000-4000-8000-000000000000"], &path);
        run("chmod", &["+a", "group:_www deny read"], &path);
        run("chmod", &["+a", "user:daemon allow read,write"], &path);
        std::os::unix::fs::chown(&path, None, Some(12)).unwrap(); // everyone. 누구나 여기 속한다
        run("touch", &["-t", "202001020304.05"], &path); // 만든 시각도 함께 당겨진다
        // 폴더에서 물려받는 허용이 저장할 때 새로 붙으면, 막아 둔 문서가 열린다
        write(&root, "plain.dbml", "old");
        run("chmod", &["+a", "group:_www allow read,file_inherit"], &root);
        let version = read_doc_at(&root, "plain.dbml").unwrap().unwrap().version;
        saved_version(save_doc_at(&root, "plain.dbml", "new", Some(&version)).unwrap());
        assert_eq!(run("ls", &["-le"], &root.join("plain.dbml")).lines().count(), 1);
        let look = || {
            let attributes = ["com.apple.metadata:_kMDItemUserTags", "com.example.owner", "com.apple.quarantine"].map(|name| run("xattr", &["-px", name], &path));
            let acl = run("ls", &["-le"], &path).lines().skip(1).map(str::to_owned).collect::<Vec<_>>();
            let meta = fs::metadata(&path).unwrap();
            (attributes, acl, meta.gid(), meta.mode(), meta.created().unwrap())
        };
        let before = look();
        assert_eq!(before.1.len(), 2);
        let version = read_doc_at(&root, "a.dbml").unwrap().unwrap().version;
        saved_version(save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap());
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
        assert_eq!(look(), before);
        assert!(fs::metadata(&path).unwrap().modified().unwrap().elapsed().unwrap().as_secs() < 600, "수정 시각까지 옛것이면 버전이 겹친다");
    }

    /// 원본의 ACL은 임시 파일에도 옮겨 붙는다. 지우기를 막는 항목이면 임시 파일이 남아 그 뒤의 저장까지 막는다.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_that_denies_replacing_leaves_no_temp_file_and_saves_once_allowed() {
        let root = temp_root();
        write(&root, "a.dbml", "original");
        let path = root.join("a.dbml");
        let acl = |args: &[&str]| assert!(std::process::Command::new("chmod").args(args).arg(&path).status().unwrap().success());
        acl(&["+a", "everyone deny delete"]);
        let version = read_doc_at(&root, "a.dbml").unwrap().unwrap().version;
        for _ in 0..2 {
            let error = save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap_err();
            assert!(error.contains("권한"), "{error}");
            assert_eq!(names(&root), ["a.dbml"]);
        }
        assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        acl(&["-N"]);
        saved_version(save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap());
    }

    /// 함께 쓰는 폴더에서는 남이 임시 파일 자리에 내 다른 파일의 하드 링크를 둘 수 있다. 치운다고 그 파일의 제한을 풀면 안 된다.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_link_in_the_temp_files_place_never_loosens_the_file_it_points_to() {
        let root = temp_root();
        write(&root, "a.dbml", "original");
        write(&root, "secret", "secret");
        let run = |program: &str, args: &[&str]| {
            let out = std::process::Command::new(program).args(args).arg(root.join("secret")).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8(out.stdout).unwrap()
        };
        run("chmod", &["+a", "everyone deny delete"]);
        run("chmod", &["+a", "group:_www deny read"]);
        fs::hard_link(root.join("secret"), root.join(tmp_for_a())).unwrap();
        let before = run("ls", &["-le"]);
        let version = read_doc_at(&root, "a.dbml").unwrap().unwrap().version;
        assert!(save_doc_at(&root, "a.dbml", "new", Some(&version)).is_err());
        assert_eq!(run("ls", &["-le"]), before);
        assert_eq!(fs::read_to_string(root.join("secret")).unwrap(), "secret");
        run("chmod", &["-N"]);
        saved_version(save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap());
        assert_eq!(fs::read_to_string(root.join("secret")).unwrap(), "secret");
    }
    /// 줄마다 같은 숫자를 적은 큰 문서. 한 줄이라도 다르면 쓰다 만 것이다.
    fn numbered(n: u64) -> String {
        format!("// {n}\n").repeat(20_000)
    }
    fn number_in(text: &str) -> u64 {
        text.lines().next().and_then(|line| line.strip_prefix("// ")?.parse().ok()).expect("첫 줄에 숫자가 있다")
    }

    /// 아래 시험이 따로 띄우는 프로세스. a.dbml의 숫자를 하나씩 올려 저장한다. DAEDALUS_SAVES만큼 저장하면 끝난다.
    #[test]
    #[ignore = "다른 시험이 띄운다"]
    fn child_that_keeps_saving() {
        let Ok(root) = std::env::var("DAEDALUS_CHILD_ROOT") else { return };
        let mut left: u64 = std::env::var("DAEDALUS_SAVES").map_or(u64::MAX, |n| n.parse().unwrap());
        while left > 0 {
            let Ok(Some(doc)) = read_doc_at(Path::new(&root), "a.dbml") else { continue }; // 읽는 동안 계속 바뀌면 다시 읽는다
            if left != u64::MAX {
                std::thread::sleep(std::time::Duration::from_millis(5)); // 다른 쪽도 저장할 틈
            }
            if let SaveResult::Saved { .. } = save_doc_at(Path::new(&root), "a.dbml", numbered(number_in(&doc.text) + 1), Some(&doc.version)).unwrap() {
                left -= 1;
            }
        }
    }

    /// 쉬지 않고 저장하는 앱을 아무 때나 강제로 끝내도 문서는 옛 내용이나 새 내용 그대로다. 200번은 `DAEDALUS_KILLS=200`으로 돌린다.
    #[test]
    fn killing_the_app_while_it_saves_never_leaves_half_a_document() {
        let root = temp_root();
        write(&root, "a.dbml", &numbered(0));
        let kills: u32 = std::env::var("DAEDALUS_KILLS").map_or(10, |n| n.parse().unwrap());
        let read = || fs::read_to_string(root.join("a.dbml")).unwrap();
        for _ in 0..kills {
            let before = number_in(&read());
            let mut child = std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--ignored", "--exact", "workspace::tests::child_that_keeps_saving"])
                .env("DAEDALUS_CHILD_ROOT", &*root)
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap();
            while number_in(&read()) == before {
                assert!(child.try_wait().unwrap().is_none(), "저장하지 못하고 끝났습니다");
                std::thread::sleep(std::time::Duration::from_millis(1));
            }
            let nanos = std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap().subsec_nanos();
            std::thread::sleep(std::time::Duration::from_micros(u64::from(nanos / 1000 % 20_000)));
            child.kill().unwrap();
            child.wait().unwrap();
            let text = read();
            assert_eq!(text, numbered(number_in(&text)));
        }
    }

    #[cfg(unix)]
    fn tmp_for_a() -> String {
        format!(".~a.dbml.{}.tmp", std::process::id())
    }

    #[test]
    fn only_our_old_leftovers_are_swept() {
        let root = temp_root();
        let ours = [".~a.dbml.123.tmp", ".~a.dbml.layout.json.123.tmp", ".~그림.drawio.lock", ".b.excalidraw.daedalus-tmp"];
        let others = [".~a.dbml.tmp", ".~a.docx.123.tmp", ".~lock.a.dbml#", ".a.dbml.tmp", ".~.tmp", "~a.dbml.123.tmp", ".env"];
        let yesterday = std::time::SystemTime::now() - std::time::Duration::from_secs(25 * 60 * 60);
        for name in ours.iter().chain(&others) {
            write(&root, name, "x");
            fs::File::options().write(true).open(root.join(name)).unwrap().set_modified(yesterday).unwrap();
        }
        write(&root, ".~now.dbml.9.tmp", "지금 저장하는 중");
        list_docs_at(&root, 1).unwrap();
        let mut left: Vec<_> = fs::read_dir(&*root).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        let mut expected: Vec<_> = others.iter().chain(&[".~now.dbml.9.tmp"]).map(ToString::to_string).collect();
        left.sort();
        expected.sort();
        assert_eq!(left, expected);
    }

    /// 두 프로세스가 같은 문서를 저장해도 "저장됨"으로 답한 것은 모두 남는다.
    #[test]
    fn two_programs_never_both_save_over_each_other() {
        const SAVES: u64 = 30;
        let root = temp_root();
        write(&root, "a.dbml", &numbered(0));
        let save = || {
            std::process::Command::new(std::env::current_exe().unwrap())
                .args(["--ignored", "--exact", "workspace::tests::child_that_keeps_saving"])
                .envs([("DAEDALUS_CHILD_ROOT", root.as_os_str()), ("DAEDALUS_SAVES", SAVES.to_string().as_ref())])
                .stdout(std::process::Stdio::null())
                .spawn()
                .unwrap()
        };
        let children = [save(), save()];
        for mut child in children {
            assert!(child.wait().unwrap().success());
        }
        assert_eq!(number_in(&fs::read_to_string(root.join("a.dbml")).unwrap()), 2 * SAVES);
    }

    #[test]
    fn a_lock_left_by_a_dead_program_does_not_stop_saving() {
        let root = temp_root();
        write(&root, ".~a.dbml.lock", "");
        saved_version(save_doc_at(&root, "a.dbml", "new", None).unwrap());
        assert!(!root.join(".~a.dbml.lock").exists());
    }

    #[cfg(unix)]
    #[test]
    fn an_export_that_fails_keeps_the_file_it_would_replace() {
        use std::os::unix::fs::PermissionsExt;
        let root = temp_root();
        write(&root, "old.png", "old");
        std::os::unix::fs::symlink(root.join("old.png"), root.join("link.png")).unwrap();
        write_export(&root.join("link.png"), b"new").unwrap();
        write_export(&root.join("fresh.png"), b"new").unwrap();
        assert_eq!(fs::read_to_string(root.join("old.png")).unwrap(), "new");
        assert!(root.join("link.png").is_symlink());
        fs::set_permissions(root.join("old.png"), fs::Permissions::from_mode(0o444)).unwrap();
        assert!(write_export(&root.join("old.png"), b"newer").unwrap_err().to_string().starts_with("읽기 전용"));
        assert_eq!(fs::read_to_string(root.join("old.png")).unwrap(), "new");
    }

    #[test]
    fn a_read_only_file_opens_but_is_never_replaced() {
        let root = temp_root();
        write(&root, "a.dbml", "original");
        let path = root.join("a.dbml");
        let lock = |on| {
            let mut permissions = fs::metadata(&path).unwrap().permissions();
            permissions.set_readonly(on);
            fs::set_permissions(&path, permissions).unwrap();
        };
        let refused = || {
            let doc = read_doc_at(&root, "a.dbml").unwrap().unwrap();
            assert!(doc.read_only);
            let error = save_doc_at(&root, "a.dbml", "new", Some(&doc.version)).unwrap_err();
            assert!(error.contains("읽기 전용"), "{error}");
            assert_eq!(fs::read_to_string(&path).unwrap(), "original");
        };
        lock(true);
        refused();
        lock(false);
        #[cfg(target_os = "macos")]
        {
            // Finder의 잠금은 권한 비트에 보이지 않는다
            let finder_lock = |flag: &str| assert!(std::process::Command::new("chflags").arg(flag).arg(&path).status().unwrap().success());
            finder_lock("uchg");
            refused();
            finder_lock("nouchg");
        }
        let doc = read_doc_at(&root, "a.dbml").unwrap().unwrap();
        assert!(!doc.read_only);
        saved_version(save_doc_at(&root, "a.dbml", "new", Some(&doc.version)).unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_without_write_permission_keeps_the_file_and_says_so() {
        use std::os::unix::fs::PermissionsExt;
        let root = temp_root();
        write(&root, "a.dbml", "original");
        let version = read_doc_at(&root, "a.dbml").unwrap().unwrap().version;
        fs::set_permissions(&*root, fs::Permissions::from_mode(0o555)).unwrap();
        let saved = save_doc_at(&root, "a.dbml", "new", Some(&version));
        fs::set_permissions(&*root, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(saved.unwrap_err().contains("권한"));
        assert_eq!(fs::read_to_string(root.join("a.dbml")).unwrap(), "original");
        saved_version(save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap()); // 원인이 사라지면 그대로 저장된다
    }

    /// 붙였다 뗄 수 있는 10MB 디스크. 만들어 붙이느라 몇 초가 걸려, 쓰는 시험은 따로 부른다: `cargo test disk -- --ignored`
    #[cfg(target_os = "macos")]
    struct Disk {
        root: PathBuf,
        folder: TempRoot,
    }
    #[cfg(target_os = "macos")]
    impl Disk {
        fn new() -> Self {
            let folder = temp_root();
            let disk = Disk { root: folder.join("disk"), folder };
            fs::create_dir(&disk.root).unwrap();
            assert!(Self::hdiutil(&["create", "-quiet", "-size", "10m", "-fs", "APFS", "-volname", "daedalus-test"], &disk.image()));
            disk.attach();
            disk
        }
        fn image(&self) -> PathBuf {
            self.folder.join("small.dmg")
        }
        fn hdiutil(args: &[&str], path: &Path) -> bool {
            std::process::Command::new("hdiutil").args(args).arg(path).status().unwrap().success()
        }
        fn attach(&self) {
            assert!(Self::hdiutil(&["attach", "-quiet", "-nobrowse", "-mountpoint", self.root.to_str().unwrap()], &self.image()));
        }
        fn detach(&self) -> bool {
            Self::hdiutil(&["detach", "-quiet", "-force"], &self.root)
        }
    }
    #[cfg(target_os = "macos")]
    impl Drop for Disk {
        fn drop(&mut self) {
            if is_mount_point(&self.root) {
                self.detach();
            }
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn a_full_disk_keeps_the_file_and_saves_again_after_making_room() {
        let disk = &Disk::new().root;
        let original = "o".repeat(300_000);
        let version = saved_version(save_doc_at(disk, "a.dbml", &original, None).unwrap());
        let mut filler = fs::File::create(disk.join("filler")).unwrap();
        while filler.write_all(&[1; 64 * 1024]).is_ok() {}
        drop(filler);
        let bigger = "n".repeat(3_000_000);
        let full = save_doc_at(disk, "a.dbml", &bigger, Some(&version)).unwrap_err();
        assert!(full.contains("공간을 비워"), "{full}");
        assert_eq!(fs::read_to_string(disk.join("a.dbml")).unwrap(), original);
        assert_eq!(list_docs_at(disk, 0).unwrap().docs.len(), 1);
        assert!(!names(disk).iter().any(|n| n.ends_with("tmp")), "{:?}", names(disk));
        fs::remove_file(disk.join("filler")).unwrap();
        saved_version(save_doc_at(disk, "a.dbml", &bigger, Some(&version)).unwrap());
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn a_pulled_disk_is_reported_and_works_again_once_back() {
        let disk = Disk::new();
        set_root(&WorkspaceState::default(), disk.root.clone()).unwrap();
        let version = saved_version(save_doc_at(&disk.root, "a.dbml", "Table a {}", None).unwrap());
        assert!(disk.detach());
        assert!(disk.root.is_dir(), "붙였던 자리는 빈 폴더로 남는다");
        assert!(read_open_doc_at(&disk.root, "a.dbml").unwrap_err().starts_with("작업 폴더를 찾지 못했습니다"));
        assert!(save_doc_at(&disk.root, "b.dbml", "new", None).is_err());
        assert!(names(&disk.root).is_empty());
        disk.attach();
        saved_version(save_doc_at(&disk.root, "a.dbml", "new", Some(&version)).unwrap());
    }

    /// 외장 디스크가 빠지거나 네트워크 드라이브가 끊겼을 때다.
    #[test]
    fn a_vanished_workspace_is_not_a_deleted_document() {
        let tmp = temp_root();
        let root = tmp.join("drive");
        write(&root, "a.dbml", "Table a {}");
        let version = read_open_doc_at(&root, "a.dbml").unwrap().unwrap().version;
        fs::remove_dir_all(&root).unwrap();
        for error in [
            read_open_doc_at(&root, "a.dbml").unwrap_err(),
            save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap_err(),
            save_doc_at(&root, "b.dbml", "new", None).unwrap_err(),
        ] {
            assert!(error.starts_with("작업 폴더를 찾지 못했습니다"), "{error}");
        }
        fs::create_dir(&root).unwrap();
        assert_eq!(read_open_doc_at(&root, "a.dbml").unwrap(), None);
        assert_eq!(save_doc_at(&root, "a.dbml", "new", Some(&version)).unwrap(), SaveResult::Conflict { disk_version: None });
    }

    #[test]
    fn remembering_a_workspace_keeps_the_other_settings() {
        let root = temp_root();
        let settings = root.join("config/settings.json");
        remember_at(&settings, &root).unwrap(); // 처음에는 폴더도 파일도 없다
        assert_eq!(remembered_at(&settings).as_deref(), Some(&*root));
        fs::write(&settings, r#"{"other":{"a":1},"lastWorkspace":"/old"}"#).unwrap();
        remember_at(&settings, &root).unwrap();
        assert_eq!(remembered_at(&settings).as_deref(), Some(&*root));
        assert_eq!(read_settings(&settings)["other"]["a"], 1);
        fs::write(&settings, "{").unwrap(); // 깨진 파일 때문에 폴더를 못 열지는 않는다
        assert_eq!(remembered_at(&settings), None);
        remember_at(&settings, &root).unwrap();
        assert_eq!(remembered_at(&settings).as_deref(), Some(&*root));
    }

    #[cfg(unix)]
    #[test]
    fn a_disk_pulled_while_the_app_was_closed_is_a_vanished_workspace() {
        let root = temp_root();
        let settings = root.join("settings.json");
        remember_at(&settings, Path::new("/dev")).unwrap();
        ensure_root(&remembered_at(&settings).unwrap()).unwrap();
        // 붙어 있던 자리가 다시 켰을 때는 보통 폴더다
        let there = fs::read_to_string(&settings).unwrap().replace("\"/dev\"", &format!("{root:?}", root = &*root));
        fs::write(&settings, there).unwrap();
        assert!(ensure_root(&remembered_at(&settings).unwrap()).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn an_emptied_mount_point_is_a_vanished_workspace() {
        assert!(is_mount_point(Path::new("/dev")));
        let root = temp_root();
        mounts().insert(root.to_path_buf()); // 열 때는 볼륨이 붙어 있었다
        assert!(read_open_doc_at(&root, "a.dbml").unwrap_err().starts_with("작업 폴더를 찾지 못했습니다"));
        assert!(save_doc_at(&root, "a.dbml", "new", None).is_err());
        assert!(names(&root).is_empty());
        // 사용자가 이 폴더를 다시 골라 열면 보통 폴더로 다룬다
        set_root(&WorkspaceState::default(), root.to_path_buf()).unwrap();
        saved_version(save_doc_at(&root, "a.dbml", "new", None).unwrap());
    }

    /// 명령을 처리하는 스레드는 CPU 수만큼이다. 끊긴 드라이브를 읽는 명령이 그보다 많이 쌓여도 다른 명령은 돌아야 한다.
    #[test]
    fn hung_disk_work_does_not_stop_other_commands() {
        let (release, hung) = std::sync::mpsc::channel::<()>();
        let hung = std::sync::Arc::new(Mutex::new(hung));
        for _ in 0..4 * std::thread::available_parallelism().unwrap().get() {
            let hung = hung.clone();
            tauri::async_runtime::spawn(on_disk(move || Ok(hung.lock().unwrap().recv().is_ok())));
        }
        let (done, answer) = std::sync::mpsc::channel();
        tauri::async_runtime::spawn(async move { done.send(()) });
        answer.recv_timeout(std::time::Duration::from_secs(20)).expect("다른 명령이 돌지 않는다");
        drop(release);
    }

    #[test]
    fn a_hung_save_does_not_hold_up_reads_and_drafts() {
        let state: &'static WorkspaceState = Box::leak(Box::default());
        set_root(state, "/ws".into()).unwrap();
        let _saving = open_root(state).unwrap(); // 저장이 끝나지 않는다
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || tx.send(current_root(state)));
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(20)).expect("저장을 기다린다").unwrap(), Path::new("/ws"));
    }

    #[test]
    fn documents_over_the_limit_are_refused_and_never_written() {
        let root = temp_root();
        let file = fs::File::create(root.join("big.excalidraw")).unwrap();
        file.set_len(MAX_DOC_BYTES + 1).unwrap();
        let error = read_doc_at(&root, "big.excalidraw").unwrap_err();
        assert!(error.contains("(201MB)") && error.contains("200MB"), "{error}");
        file.set_len(MAX_DOC_BYTES).unwrap();
        assert_eq!(read_doc_at(&root, "big.excalidraw").unwrap().unwrap().text.len() as u64, MAX_DOC_BYTES);
        assert!(save_doc_at(&root, "new.excalidraw", vec![b' '; MAX_DOC_BYTES as usize + 1], None).unwrap_err().contains("너무 큽니다"));
        assert_eq!(names(&root), vec!["big.excalidraw"]);
    }

    /// 크기를 확인한 뒤에 커지는 파일이다. /dev/zero는 크기가 0인데 끝이 없다.
    #[cfg(unix)]
    #[test]
    fn a_file_that_grows_while_reading_stops_at_the_limit() {
        let endless = fs::File::open("/dev/zero").unwrap();
        assert!(read_stable(endless, "a.dbml", 1000).unwrap_err().contains("너무 큽니다"));
    }

    #[test]
    fn missing_file_reads_as_none() {
        let root = temp_root();
        assert_eq!(read_doc_at(&root, "orders.dbml.layout.json").unwrap(), None);
    }

    #[test]
    fn list_shows_only_docs_and_skips_hidden_and_node_modules() {
        let root = temp_root();
        for (rel, body) in [
            ("orders.dbml", ""),
            ("orders.dbml.layout.json", "{}"),
            ("notes.txt", ""),
            ("sketches/flow.excalidraw", "{}"),
            ("sketches/infra.drawio", "<mxfile/>"),
            ("sketches/infra.drawio.svg", "<svg/>"),
            (".git/x.dbml", ""),
            ("node_modules/pkg/y.dbml", ""),
            (".hidden.dbml", ""),
        ] {
            let p = root.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, body).unwrap();
        }
        let docs = list_docs_at(&root, MAX_DEPTH).unwrap().docs;
        assert_eq!(
            docs,
            vec![
                DocEntry { path: "orders.dbml".into(), kind: DocKind::Erd, online_only: false },
                DocEntry { path: "sketches/flow.excalidraw".into(), kind: DocKind::Board, online_only: false },
                DocEntry { path: "sketches/infra.drawio".into(), kind: DocKind::Drawio, online_only: false },
            ]
        );
    }

    fn write(root: &Path, rel: &str, body: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    fn names(root: &Path) -> Vec<String> {
        let mut out: Vec<String> = root.read_dir().unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        out.sort();
        out
    }

    #[test]
    fn list_shows_folders_with_docs_and_empty_folders_only() {
        let root = temp_root();
        write(&root, "deep/a/b.dbml", "");
        write(&root, "sketches/flow.excalidraw", "{}");
        write(&root, "src/components/x.ts", "");
        write(&root, "finder/.DS_Store", ""); // Finder가 만든 숨은 파일만 있으면 빈 폴더다
        write(&root, ".git/x.dbml", "");
        write(&root, "node_modules/p/y.dbml", "");
        fs::create_dir_all(root.join("empty")).unwrap();
        fs::create_dir_all(root.join("plans/q1")).unwrap(); // 빈 폴더만 든 폴더도 고를 수 있어야 한다
        assert_eq!(
            list_docs_at(&root, MAX_DEPTH).unwrap().folders,
            vec!["deep", "deep/a", "empty", "finder", "plans", "plans/q1", "sketches"]
        );
    }

    #[test]
    fn list_stops_at_the_asked_depth() {
        let root = temp_root();
        write(&root, "a/b/in.dbml", "");
        write(&root, "a/b/c/out.dbml", "");
        let paths = |depth| list_docs_at(&root, depth).unwrap().docs.into_iter().map(|d| d.path).collect::<Vec<_>>();
        assert_eq!(paths(2), vec!["a/b/in.dbml"]);
        assert_eq!(paths(MAX_DEPTH).len(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn list_skips_unreadable_folders_but_reports_an_unreadable_root() {
        use std::os::unix::fs::PermissionsExt;
        let root = temp_root();
        write(&root, "ok/a.dbml", "");
        write(&root, "locked/b.dbml", "");
        let lock = |p: &Path, mode| fs::set_permissions(p, fs::Permissions::from_mode(mode)).unwrap();
        lock(&root.join("locked"), 0o000);
        let partial = list_docs_at(&root, MAX_DEPTH);
        lock(&root.join("locked"), 0o755);
        lock(&root, 0o000);
        let whole = list_docs_at(&root, MAX_DEPTH);
        lock(&root, 0o755);
        let partial = partial.unwrap();
        assert_eq!(partial.docs.len(), 1);
        assert_eq!(partial.skipped, ["locked"]); // 말없이 빼지 않는다
        assert!(whole.is_err());
    }

    #[test]
    fn folder_paths_reject_root_hidden_parent_and_node_modules() {
        let root = temp_root();
        for bad in ["", ".git", "a/.hidden", "a/../b", "..", "/abs", "node_modules", "a/node_modules"] {
            assert!(create_folder_at(&root, bad).is_err(), "거부해야 함: {bad:?}");
            assert!(folder_contents_at(&root, bad).is_err(), "거부해야 함: {bad:?}");
        }
    }

    #[test]
    fn create_folder_makes_one_level_and_never_overwrites() {
        let root = temp_root();
        create_folder_at(&root, "plans").unwrap();
        create_folder_at(&root, "plans/q1").unwrap();
        assert!(root.join("plans/q1").is_dir());
        assert!(create_folder_at(&root, "plans").is_err(), "이미 있음");
        assert!(create_folder_at(&root, "missing/child").is_err(), "상위 폴더 없음");
    }

    #[test]
    fn folder_contents_counts_docs_and_other_files_including_hidden() {
        let root = temp_root();
        write(&root, "f/a.dbml", "");
        write(&root, "f/a.dbml.layout.json", "{}");
        write(&root, "f/sub/b.excalidraw", "{}");
        write(&root, "f/.DS_Store", "");
        assert_eq!(folder_contents_at(&root, "f").unwrap(), FolderContents { docs: 2, others: 2, capped: false });
    }

    #[test]
    fn move_takes_layout_along_and_keeps_versions() {
        let root = temp_root();
        write(&root, "orders.dbml", "Table orders {}");
        write(&root, "orders.dbml.layout.json", "{}");
        fs::create_dir_all(root.join("shop")).unwrap();
        let text_v = read_doc_at(&root, "orders.dbml").unwrap().unwrap().version;
        let layout_v = read_doc_at(&root, "orders.dbml.layout.json").unwrap().unwrap().version;
        move_doc_at(&root, "orders.dbml", "shop/sales.dbml").unwrap();
        assert_eq!(names(&root), vec!["shop"]);
        assert_eq!(read_doc_at(&root, "shop/sales.dbml").unwrap().unwrap().version, text_v);
        assert_eq!(read_doc_at(&root, "shop/sales.dbml.layout.json").unwrap().unwrap().version, layout_v);
    }

    #[test]
    fn move_never_overwrites_a_doc_or_an_orphan_layout() {
        let root = temp_root();
        write(&root, "a.dbml", "A");
        write(&root, "b.dbml", "B");
        assert!(move_doc_at(&root, "a.dbml", "b.dbml").is_err());
        // 지운 ERD의 위치 파일만 남은 자리
        write(&root, "c.dbml.layout.json", "{\"version\":1}");
        let err = move_doc_at(&root, "a.dbml", "c.dbml").unwrap_err();
        assert!(err.contains("c.dbml.layout.json"), "{err}");
        assert_eq!(names(&root), vec!["a.dbml", "b.dbml", "c.dbml.layout.json"]);
        assert_eq!(fs::read_to_string(root.join("b.dbml")).unwrap(), "B");
    }

    #[test]
    fn case_only_rename_of_an_erd_with_layout() {
        let root = temp_root();
        write(&root, "Orders.dbml", "T");
        write(&root, "Orders.dbml.layout.json", "{}");
        move_doc_at(&root, "Orders.dbml", "orders.dbml").unwrap();
        assert_eq!(names(&root), vec!["orders.dbml", "orders.dbml.layout.json"]);
    }

    #[cfg(target_os = "macos")] // NTFS는 두 이름을 다른 파일로 본다
    #[test]
    fn normalization_only_rename_of_an_erd_with_layout() {
        let root = temp_root();
        let (nfd, nfc) = ("\u{1100}\u{1161}.dbml", "\u{AC00}.dbml"); // 둘 다 "가.dbml"
        write(&root, nfd, "T");
        write(&root, &format!("{nfd}.layout.json"), "{}");
        move_doc_at(&root, nfd, nfc).unwrap();
        // 디스크 이름이 NFC로 바뀌어야 탭 경로(입력한 형태)와 목록 경로가 같다.
        assert_eq!(names(&root), vec![nfc.to_string(), format!("{nfc}.layout.json")]);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn layout_move_failure_puts_the_dbml_back() {
        let root = temp_root();
        write(&root, "a.dbml", "A");
        write(&root, "a.dbml.layout.json", "{}");
        let layout = root.join("a.dbml.layout.json");
        let chflags = |flag: &str| assert!(std::process::Command::new("chflags").arg(flag).arg(&layout).status().unwrap().success());
        chflags("uchg"); // 잠긴 파일은 rename이 EPERM으로 실패한다. 미리 검사는 통과한다
        let result = move_doc_at(&root, "a.dbml", "b.dbml");
        chflags("nouchg"); // 단언 전에 풀어야 임시 폴더가 지워진다
        assert!(result.unwrap_err().contains("되돌렸습니다"));
        assert_eq!(names(&root), vec!["a.dbml", "a.dbml.layout.json"]);
    }

    #[test]
    fn move_rejects_extension_change_layout_and_bad_targets() {
        let root = temp_root();
        write(&root, "a.dbml", "");
        write(&root, ".git/keep", "");
        for (from, to) in [
            ("a.dbml", "a.excalidraw"),
            ("a.dbml.layout.json", "b.dbml.layout.json"),
            ("a.dbml", "missing/a.dbml"),
            ("a.dbml", ".git/a.dbml"),
            ("a.dbml", "../a.dbml"),
            ("none.dbml", "b.dbml"),
        ] {
            assert!(move_doc_at(&root, from, to).is_err(), "거부해야 함: {from} → {to}");
        }
        assert!(root.join("a.dbml").exists());
    }

    #[test]
    fn layout_name_too_long_is_refused_before_anything_moves() {
        let root = temp_root();
        write(&root, "a.dbml", "A");
        write(&root, "a.dbml.layout.json", "{}");
        let long = format!("{}.dbml", "x".repeat(245)); // 250바이트. 위치 파일 이름은 262바이트라 만들 수 없다
        assert!(move_doc_at(&root, "a.dbml", &long).is_err());
        assert_eq!(names(&root), vec!["a.dbml", "a.dbml.layout.json"]);
    }

    #[cfg(unix)]
    #[test]
    fn move_and_trash_do_not_follow_folder_links() {
        let root = temp_root();
        let outside = temp_root();
        write(&root, "a.dbml", "");
        write(&outside, "x.dbml", "");
        std::os::unix::fs::symlink(&*outside, root.join("linked")).unwrap();
        assert!(move_doc_at(&root, "a.dbml", "linked/a.dbml").is_err());
        assert!(trash_at(&root, "linked/x.dbml").is_err());
        assert!(trash_at(&root, "linked").is_err());
        assert!(outside.join("x.dbml").exists() && root.join("a.dbml").exists());
    }

    #[test]
    fn trash_rejects_bad_paths_without_touching_disk() {
        let root = temp_root();
        write(&root, "a.dbml", "");
        write(&root, "a.dbml.layout.json", "{}");
        for bad in ["", "../a.dbml", "/etc", "a.dbml.layout.json", "missing.dbml", ".git"] {
            assert!(trash_at(&root, bad).is_err(), "거부해야 함: {bad:?}");
        }
        assert_eq!(names(&root), vec!["a.dbml", "a.dbml.layout.json"]);
    }
}
