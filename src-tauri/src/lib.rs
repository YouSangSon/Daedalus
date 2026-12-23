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

/// 새 버전을 받는 페이지를 기본 브라우저로 연다(DESIGN 35). 화면이 주소를 정하지 못하게 여기에 고정한다.
#[tauri::command]
fn open_download_page() -> Result<(), String> {
    const PAGE: &str = "https://github.com/YouSangSon/Daedalus/releases/latest";
    #[cfg(windows)]
    let opener = std::path::Path::new(&std::env::var_os("SystemRoot").ok_or("Windows 폴더를 찾지 못했습니다")?).join("explorer.exe");
    #[cfg(not(windows))]
    let opener = "/usr/bin/open";
    std::process::Command::new(opener).arg(PAGE).spawn().map(drop).map_err(|e| format!("다운로드 페이지를 열지 못했습니다: {e}"))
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
