mod dialogs;
mod drafts;
mod git;
mod workspace;

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
#[cfg(target_os = "macos")]
use tauri::menu::PredefinedMenuItem;
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

/// 종료 요청 세대. 프런트엔드가 종료를 취소하면 세대가 바뀌어, 대기 중인 강제 종료가 무효가 된다.
#[derive(Default)]
struct QuitRequest(AtomicU64);

/// 프런트엔드가 응답하지 않을 때 강제로 끝내기까지 기다리는 시간.
const QUIT_FALLBACK: Duration = Duration::from_secs(5);

/// 기본 메뉴의 Quit은 저장 기회 없이 곧바로 끝나므로(DESIGN 8.3) 직접 만든 Quit이 이 함수를 부른다.
fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    let generation = app.state::<QuitRequest>().0.fetch_add(1, Ordering::SeqCst) + 1;
    if let Err(e) = app.emit("flush-and-quit", ()) {
        eprintln!("종료 이벤트를 보내지 못해 바로 종료합니다: {e}");
        app.exit(0);
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_FALLBACK);
        if app.state::<QuitRequest>().0.load(Ordering::SeqCst) == generation {
            eprintln!("프런트엔드가 {}초 안에 응답하지 않아 강제로 종료합니다", QUIT_FALLBACK.as_secs());
            app.exit(0);
        }
    });
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn cancel_quit(request: State<'_, QuitRequest>) {
    request.0.fetch_add(1, Ordering::SeqCst);
}

/// 주소를 기본 브라우저로 연다. 화면이 주소를 정하지 못하게 아래 명령에 고정한 것만 넘긴다.
fn open_page(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        // explorer.exe에 넘기면 ?나 &가 든 주소에서 브라우저 대신 폴더 창이 열리기도 한다
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (open, url) = (wide("open"), wide(url));
        // SAFETY: 두 문자열은 0으로 끝나고 호출이 끝날 때까지 살아 있다. 나머지 포인터는 비워도 된다.
        let code = unsafe { ShellExecuteW(std::ptr::null_mut(), open.as_ptr(), url.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) } as usize;
        if code > 32 { Ok(()) } else { Err(format!("브라우저를 열지 못했습니다(코드 {code})")) }
    }
    #[cfg(not(windows))]
    std::process::Command::new("/usr/bin/open").arg(url).spawn().map(drop).map_err(|e| format!("브라우저를 열지 못했습니다: {e}"))
}

/// 새 버전을 받는 페이지(DESIGN 35).
#[tauri::command]
fn open_download_page() -> Result<(), String> {
    open_page("https://github.com/YouSangSon/Daedalus/releases/latest")
}

/// 의견을 적는 GitHub 양식(DESIGN 39). 버전과 운영체제만 채운다. 문서 이름이나 내용은 넣지 않는다.
#[tauri::command]
fn open_feedback_page(app: AppHandle) -> Result<(), String> {
    let os = if cfg!(windows) { "Windows" } else { "macOS" };
    open_page(&format!(
        "https://github.com/YouSangSon/Daedalus/issues/new?template=feedback.yml&version={}&os={os}",
        app.package_info().version
    ))
}

/// 앱과 함께 설치된 MCP 서버 파일의 경로(DESIGN 40).
#[tauri::command]
fn mcp_server_path(app: AppHandle) -> Result<String, String> {
    let path = app.path().resolve("mcp/daedalus-mcp.mjs", tauri::path::BaseDirectory::Resource).map_err(|e| e.to_string())?;
    if !path.is_file() {
        return Err("MCP 서버 파일이 없습니다. 앱을 다시 설치해 주세요.".into());
    }
    let path = path.to_string_lossy();
    Ok(path.strip_prefix(r"\\?\").unwrap_or(&path).to_string()) // Windows의 긴 경로 표시. Node가 읽지 못한다
}

fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let quit = MenuItem::with_id(app, "quit", "Daedalus 종료", true, Some("CmdOrCtrl+Q"))?;
    // Windows의 WebView는 Ctrl+C/V를 스스로 처리한다. 메뉴로 두면 단축키를 가로챈다.
    #[cfg(not(target_os = "macos"))]
    return Menu::with_items(app, &[&Submenu::with_items(app, "Daedalus", true, &[&quit])?]);
    // Mac 앱이면 있어야 할 ⌘H, ⌘M, ⌃⌘F도 기본 메뉴와 함께 사라지므로 넣는다. 나머지 단축키는 화면이 듣는다(src/app/shortcuts.ts).
    #[cfg(target_os = "macos")]
    let app_menu = Submenu::with_items(
        app,
        "Daedalus",
        true,
        &[
            &PredefinedMenuItem::hide(app, Some("Daedalus 가리기"))?,
            &PredefinedMenuItem::hide_others(app, Some("기타 가리기"))?,
            &PredefinedMenuItem::show_all(app, Some("모두 보기"))?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    // 기본 메뉴를 바꾸면 Edit 메뉴가 사라져 WebView에서 Cmd+C/V가 동작하지 않는다(DESIGN 8.3).
    #[cfg(target_os = "macos")]
    let edit_menu = Submenu::with_items(
        app,
        "편집",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    #[cfg(target_os = "macos")]
    let window_menu = Submenu::with_items(
        app,
        "윈도우",
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some("최소화"))?,
            &PredefinedMenuItem::fullscreen(app, Some("전체 화면"))?,
        ],
    )?;
    #[cfg(target_os = "macos")]
    Menu::with_items(app, &[&app_menu, &edit_menu, &window_menu])
}

/// 앱 자체 페이지만 열어 둔다(DESIGN 11). 링크를 눌러도 외부 사이트로 넘어가지 않는다.
/// 새 창 요청(window.open, target=_blank)은 새 창 처리기를 두지 않아 wry가 이미 거절한다.
/// `dev`는 `tauri dev`로 띄웠는지다. 그때만 tauri.conf.json의 devUrl을 허용한다.
fn is_app_url(url: &tauri::Url, dev: bool) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" if cfg!(windows) && url.host_str() == Some("tauri.localhost") => url.port().is_none(), // Windows의 앱 주소
        "http" => dev && url.host_str() == Some("localhost") && url.port() == Some(1420),
        _ => url.as_str() == "about:blank",
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("navigation-guard")
                .on_navigation(|_, url| {
                    let allowed = is_app_url(url, cfg!(dev));
                    if !allowed {
                        eprintln!("앱 밖으로의 이동을 막았습니다: {url}");
                    }
                    allowed
                })
                .build(),
        )
        .manage(workspace::WorkspaceState::default())
        .manage(QuitRequest::default())
        .menu(build_menu)
        .on_menu_event(|app, event| {
            if event.id() == "quit" {
                request_quit(app);
            }
        })
        .invoke_handler(tauri::generate_handler![
            workspace::restore_workspace,
            workspace::list_docs,
            workspace::read_doc,
            workspace::save_doc,
            workspace::create_folder,
            workspace::folder_contents,
            workspace::move_doc,
            workspace::trash,
            drafts::save_draft,
            drafts::read_draft,
            drafts::clear_draft,
            drafts::list_drafts,
            dialogs::pick_workspace,
            dialogs::import_sql_file,
            dialogs::export_file,
            git::git_log,
            git::git_file,
            open_download_page,
            open_feedback_page,
            mcp_server_path,
            quit,
            cancel_quit,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::is_app_url;

    fn allowed(url: &str) -> bool {
        is_app_url(&url.parse().unwrap(), false)
    }

    #[test]
    fn only_app_pages_are_allowed() {
        assert!(allowed("tauri://localhost/index.html"));
        assert!(allowed("about:blank"));
        assert_eq!(allowed("http://tauri.localhost/index.html"), cfg!(windows));
        assert!(!allowed("http://localhost:1420/"), "배포 빌드는 devUrl을 막는다");
        assert!(is_app_url(&"http://localhost:1420/".parse().unwrap(), true));
        for outside in [
            "https://excalidraw.com/",
            "https://localhost/",
            "http://localhost:8080/",
            "http://tauri.localhost:8080/",
            "tauri://example.com/",
            "file:///etc/hosts",
            "data:text/html,hi",
            "about:srcdoc",
        ] {
            assert!(!allowed(outside), "{outside}");
        }
    }
}
