mod dialogs;
mod drafts;
mod git;
mod history;
mod log;
mod workspace;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
#[cfg(target_os = "macos")]
use tauri::menu::PredefinedMenuItem;
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::{http, AppHandle, Emitter, Manager, Runtime, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

#[derive(Default)]
struct QuitRequest {
    /// 프런트엔드가 종료 요청에 응답한 횟수. 응답하면 값이 바뀌어, 대기 중인 강제 종료가 무효가 된다.
    answered: AtomicU64,
    forced: AtomicBool,
}

/// 프런트엔드가 응답하지 않을 때 강제로 끝내기까지 기다리는 시간.
const QUIT_FALLBACK: Duration = Duration::from_secs(5);

/// 기본 메뉴의 Quit은 저장 기회 없이 곧바로 끝나므로(DESIGN 8.3) 직접 만든 Quit이 이 함수를 부른다.
fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    if let Err(e) = app.emit("flush-and-quit", ()) {
        log::write(&format!("종료 이벤트를 보내지 못해 바로 종료합니다: {e}"));
        app.exit(0);
        return;
    }
    force_quit_later(app);
}

/// 프런트엔드가 응답하지 않으면 끝낸다. 창 닫기 버튼도 화면이 저장한 뒤에 닫으므로, 화면이 멈추면 이것이 없이는 닫히지 않는다(DESIGN 41).
fn force_quit_later<R: Runtime>(app: &AppHandle<R>) {
    let answered = app.state::<QuitRequest>().answered.load(Ordering::SeqCst);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_FALLBACK);
        let request = app.state::<QuitRequest>();
        if request.answered.load(Ordering::SeqCst) == answered {
            request.forced.store(true, Ordering::SeqCst);
            log::write(&format!("프런트엔드가 {}초 안에 응답하지 않아 강제로 종료합니다", QUIT_FALLBACK.as_secs()));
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
    request.answered.fetch_add(1, Ordering::SeqCst);
}

/// 화면을 그리는 프로세스가 죽으면 창만 남고 내용이 빈다. 다시 띄운다. 곧바로 또 죽으면 되풀이하지 않고 알린다.
fn screen_died(webview: &tauri::Webview, reloadable: bool) {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    let last = LAST.lock().unwrap_or_else(|e| e.into_inner()).replace(Instant::now());
    log::screen_died();
    if reloadable && last.is_none_or(|last| last.elapsed() > Duration::from_secs(30)) {
        let webview = webview.clone();
        // 웹뷰가 부른 처리기 안에서는 다시 띄우지 못할 수 있어 끝난 뒤에 한다
        std::thread::spawn(move || {
            if let Err(e) = webview.reload() {
                log::write(&format!("화면을 다시 띄우지 못했습니다: {e}"));
            }
        });
    } else {
        webview.dialog().message("화면이 멈춰 다시 띄우지 못했습니다. 창을 닫고 앱을 다시 켜 주세요.").kind(MessageDialogKind::Error).show(|_| {});
    }
}

/// Windows에서는 Tauri가 화면 프로세스의 죽음을 알려 주지 않아 직접 듣는다.
#[cfg(windows)]
fn watch_screen(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED as BROWSER, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED as RENDERER,
    };
    let webview = window.as_ref().clone();
    window.with_webview(move |inner| {
        let handler = webview2_com::ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let mut kind = BROWSER;
            if let Some(args) = args {
                // SAFETY: 웹뷰가 넘긴 살아 있는 객체에 종류를 묻는다
                unsafe { args.ProcessFailedKind(&mut kind) }?;
            }
            // 브라우저 프로세스가 죽으면 웹뷰까지 닫혀 다시 띄울 수 없다. 나머지는 웹뷰가 스스로 되살린다
            if kind == RENDERER || kind == BROWSER {
                screen_died(&webview, kind == RENDERER);
            }
            Ok(())
        }));
        // SAFETY: with_webview가 웹뷰를 만든 스레드에서 부른다
        if let Err(e) = unsafe { inner.controller().CoreWebView2().and_then(|core| core.add_ProcessFailed(&handler, &mut 0)) } {
            log::write(&format!("화면 프로세스를 지켜보지 못합니다: {e}"));
        }
    })
}

/// 주소는 기본 브라우저로, 파일은 기본 앱으로 연다. 화면이 대상을 정하지 못하게 Rust가 정한 것만 넘긴다.
pub(crate) fn open_external(target: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        // explorer.exe에 넘기면 ?나 &가 든 주소에서 브라우저 대신 폴더 창이 열리기도 한다
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (open, target) = (wide("open"), wide(target));
        // SAFETY: 두 문자열은 0으로 끝나고 호출이 끝날 때까지 살아 있다. 나머지 포인터는 비워도 된다.
        let code = unsafe { ShellExecuteW(std::ptr::null_mut(), open.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL) } as usize;
        if code > 32 { Ok(()) } else { Err(format!("열지 못했습니다(코드 {code})")) }
    }
    #[cfg(not(windows))]
    std::process::Command::new("/usr/bin/open").arg(target).spawn().map(drop).map_err(|e| format!("열지 못했습니다: {e}"))
}

/// 새 버전을 받는 페이지(DESIGN 35).
#[tauri::command]
fn open_download_page() -> Result<(), String> {
    open_external("https://github.com/YouSangSon/Daedalus/releases/latest")
}

/// 의견을 적는 GitHub 양식(DESIGN 39). 버전과 운영체제만 채운다. 문서 이름이나 내용은 넣지 않는다.
#[tauri::command]
fn open_feedback_page(app: AppHandle) -> Result<(), String> {
    let os = if cfg!(windows) { "Windows" } else { "macOS" };
    open_external(&format!(
        "https://github.com/YouSangSon/Daedalus/issues/new?template=feedback.yml&version={}&os={os}",
        app.package_info().version
    ))
}

/// 관리자가 새 버전 확인을 껐는지. 화면이 스스로 묻지 않는다.
#[tauri::command]
fn update_check_disabled() -> bool {
    std::env::var("DAEDALUS_DISABLE_UPDATE_CHECK").is_ok_and(|value| value == "1")
}

/// 앱과 함께 설치된 파일의 경로.
fn resource(app: &AppHandle, name: &str) -> Result<String, String> {
    let path = app.path().resolve(name, tauri::path::BaseDirectory::Resource).map_err(|e| e.to_string())?;
    if !path.is_file() {
        return Err(format!("{name} 파일이 없습니다. 앱을 다시 설치해 주세요."));
    }
    let path = path.to_string_lossy();
    Ok(path.strip_prefix(r"\\?\").unwrap_or(&path).to_string()) // Windows의 긴 경로 표시. Node가 읽지 못한다
}

/// MCP 서버 파일의 경로(DESIGN 40).
#[tauri::command]
fn mcp_server_path(app: AppHandle) -> Result<String, String> {
    resource(&app, "mcp/daedalus-mcp.mjs")
}

/// 앱에 든 오픈소스의 라이선스 고지(DESIGN 41).
#[tauri::command]
fn open_licenses(app: AppHandle) -> Result<(), String> {
    open_external(&resource(&app, "licenses/THIRD-PARTY-NOTICES.txt")?)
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

/// draw.io 화면의 CSP(DESIGN 43). `sandbox`에 allow-same-origin을 더하면 그 안의 스크립트가 앱 명령에 닿는다. iframe 밖에서 열려도 같게 머리글로도 보낸다.
/// 이렇게 떼어 놓은 출처에서 WebKit은 'self'를 아무것과도 맞지 않는다고 보아 주소를 적는다. 앞의 것은 macOS, 뒤의 것은 Windows의 주소다.
const DRAWIO_CSP: &str = "sandbox allow-scripts; \
    default-src drawio: http://drawio.sandbox.localhost; \
    img-src drawio: http://drawio.sandbox.localhost data: blob:; \
    font-src drawio: http://drawio.sandbox.localhost data:; \
    style-src drawio: http://drawio.sandbox.localhost 'unsafe-inline'; \
    frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

/// 앱과 다른 출처에서 띄우는 draw.io의 파일. 주소는 src/drawio/drawioFile.ts의 editorUrl이 정한다.
fn drawio_file<R: Runtime>(app: &AppHandle<R>, path: &str) -> http::Response<Vec<u8>> {
    let asset = path.starts_with("/drawio/").then(|| app.asset_resolver().get(path.into())).flatten();
    // Tauri는 없는 파일 대신 앱의 첫 화면을 준다. draw.io의 화면은 하나뿐이다
    let asset = asset.filter(|asset| asset.mime_type() != "text/html" || path == "/drawio/index.html");
    let response = http::Response::builder().header("Access-Control-Allow-Origin", "*"); // 떼어 놓은 출처에서는 자기 파일도 남의 것이다
    match asset {
        Some(asset) => response
            .header("Content-Type", asset.mime_type())
            .header("Content-Security-Policy", DRAWIO_CSP)
            .body(asset.bytes().to_vec()),
        None => response.status(404).body(Vec::new()),
    }
    .expect("머리글은 모두 고정된 값이다")
}

/// 앱 자체 페이지만 열어 둔다(DESIGN 11). 링크를 눌러도 외부 사이트로 넘어가지 않는다.
/// 새 창 요청(window.open, target=_blank)은 새 창 처리기를 두지 않아 wry가 이미 거절한다.
/// `dev`는 `tauri dev`로 띄웠는지다. 그때만 tauri.conf.json의 devUrl을 허용한다.
fn is_app_url(url: &tauri::Url, dev: bool) -> bool {
    let drawio = url.path().starts_with("/drawio/"); // 앱의 출처로는 열지 않는다(DESIGN 43)
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost") && !drawio,
        "drawio" => url.host_str() == Some("localhost"), // macOS는 iframe의 이동도 여기에 묻는다
        "http" if cfg!(windows) && url.host_str() == Some("tauri.localhost") => url.port().is_none() && !drawio, // Windows의 앱 주소
        "http" => dev && url.host_str() == Some("localhost") && url.port() == Some(1420),
        _ => url.as_str() == "about:blank",
    }
}

/// 기록에 남길 주소. 물음표 뒤에는 개인 정보가, `data:` 뒤에는 내용이 들어 있을 수 있다.
fn brief(url: &tauri::Url) -> String {
    match url.scheme() {
        "http" | "https" => url.origin().ascii_serialization() + url.path(),
        other => format!("{other}:"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // 두 번 켜면 두 앱이 같은 복구본과 열린 탭 기록을 고친다. 이미 켜진 창을 보여 준다. macOS는 스스로 하나만 띄운다. 가장 먼저 등록해야 한다
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    #[cfg(target_os = "macos")]
    let builder = builder.on_web_content_process_terminate(|webview| screen_died(webview, true));
    builder
        .register_uri_scheme_protocol("drawio", |context, request| drawio_file(context.app_handle(), request.uri().path()))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("navigation-guard")
                .on_navigation(|_, url| {
                    let allowed = is_app_url(url, cfg!(dev));
                    if !allowed {
                        log::warn(&format!("앱 밖으로의 이동을 막았습니다: {}", brief(url)));
                    }
                    allowed
                })
                .build(),
        )
        .manage(workspace::WorkspaceState::default())
        .manage(QuitRequest::default())
        .setup(|app| {
            log::init(app.handle());
            #[cfg(windows)]
            if let Some(Err(e)) = app.get_webview_window("main").map(|window| watch_screen(&window)) {
                log::write(&format!("화면 프로세스를 지켜보지 못합니다: {e}"));
            }
            drafts::leave_roaming(app.handle(), "recovery"); // 화면이 복구본을 찾기 전에
            history::clean_up(app.handle());
            Ok(())
        })
        .menu(build_menu)
        .on_menu_event(|app, event| {
            if event.id() == "quit" {
                request_quit(app);
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                force_quit_later(window.app_handle());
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
            history::list_versions,
            history::read_version,
            history::restore_version,
            history::keep_version,
            history::clear_versions,
            dialogs::pick_workspace,
            dialogs::import_sql_file,
            dialogs::export_file,
            git::git_log,
            git::git_file,
            open_download_page,
            open_feedback_page,
            mcp_server_path,
            open_licenses,
            log::last_run_crashed,
            log::versions,
            update_check_disabled,
            log::log_error,
            log::open_log,
            quit,
            cancel_quit,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // 화면이 멈춰 강제로 끝낼 때는 종료 줄을 남기지 않는다. 다음에 켤 때 화면이 같은 문서를 곧바로 열어 또 멈추지 않게 한다
            if let tauri::RunEvent::Exit = event && !app.state::<QuitRequest>().forced.load(Ordering::SeqCst) {
                log::stop();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{brief, is_app_url};

    fn allowed(url: &str) -> bool {
        is_app_url(&url.parse().unwrap(), false)
    }

    #[test]
    fn only_app_pages_are_allowed() {
        assert!(allowed("tauri://localhost/index.html"));
        assert!(allowed("about:blank"));
        assert!(allowed("drawio://localhost/drawio/index.html?embed=1"));
        assert_eq!(allowed("http://tauri.localhost/index.html"), cfg!(windows));
        assert!(!allowed("http://localhost:1420/"), "배포 빌드는 devUrl을 막는다");
        assert!(is_app_url(&"http://localhost:1420/".parse().unwrap(), true));
        for outside in [
            "https://excalidraw.com/",
            "https://localhost/",
            "http://localhost:8080/",
            "http://tauri.localhost:8080/",
            "tauri://localhost/drawio/index.html",
            "http://tauri.localhost/drawio/index.html",
            "http://drawio.sandbox.localhost/drawio/index.html", // Windows는 창 전체의 이동만 묻는다
            "tauri://example.com/",
            "file:///etc/hosts",
            "data:text/html,hi",
            "about:srcdoc",
        ] {
            assert!(!allowed(outside), "{outside}");
        }
    }

    #[test]
    fn blocked_addresses_are_logged_without_their_contents() {
        let brief = |url: &str| brief(&url.parse().unwrap());
        assert_eq!(brief("https://me:pw@example.com:8443/a/b?token=secret#part"), "https://example.com:8443/a/b");
        assert_eq!(brief("data:text/html,secret"), "data:");
        assert_eq!(brief("file:///Users/me/a.dbml"), "file:");
    }
}
