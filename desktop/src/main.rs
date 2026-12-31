// No console window beside the app on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod downloads;
#[cfg(target_os = "macos")]
mod menu;
#[cfg(target_os = "macos")]
mod picture;
#[cfg(target_os = "macos")]
mod quit_event;

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, Manager, Theme, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

const MAIN: &str = "main";

/// The title bar, and what the pages take for the system's choice.
#[tauri::command]
fn set_theme(window: WebviewWindow, theme: &str) -> tauri::Result<()> {
    window.set_theme(match theme {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    })
}

/// The pages have written down everything: src/platform/desktop.ts.
#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// Text is saved a moment after it was typed, so the pages are asked first.
/// They answer with `quit`; one that hangs does not keep the app open.
fn ask_to_quit(app: &AppHandle) {
    static ASKED: AtomicBool = AtomicBool::new(false);
    if ASKED.swap(true, Ordering::Relaxed) {
        return;
    }
    let _ = app.emit("quit", ());
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(3));
        app.exit(0);
    });
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn open_outside(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

/// The app's own pages; everything else belongs into the browser.
fn is_ours(url: &Url) -> bool {
    match url.scheme() {
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost") || (cfg!(dev) && url.host_str() == Some("localhost"))
        }
        scheme => matches!(scheme, "tauri" | "about" | "blob" | "data"),
    }
}

fn open_window(app: &AppHandle) -> tauri::Result<()> {
    let (outside, new) = (app.clone(), app.clone());
    WebviewWindowBuilder::new(app, MAIN, WebviewUrl::default())
        .title("鱼忘")
        .inner_size(1200.0, 800.0)
        .min_inner_size(360.0, 480.0)
        .center()
        // Only once there is something to see.
        .visible(false)
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                let _ = window.show();
            }
        })
        // On Windows the notes belong to this address: another one, and they
        // would seem to be gone. Never change it.
        .use_https_scheme(true)
        // Pictures are dropped into the page, not onto the window.
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            let ours = is_ours(url);
            if !ours {
                open_outside(&outside, url);
            }
            ours
        })
        .on_new_window(move |url, _| {
            open_outside(&new, &url);
            NewWindowResponse::Deny
        })
        .on_download(downloads::ask_where)
        .build()?;
    Ok(())
}

fn main() {
    let mut app = tauri::Builder::default();
    // First of all plugins, as it asks for. A Mac does this by itself.
    #[cfg(windows)]
    {
        app = app.plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)));
    }
    #[cfg(target_os = "macos")]
    {
        app = app.menu(menu::build).on_menu_event(|app, event| {
            if event.id() == menu::QUIT {
                ask_to_quit(app);
            }
        });
    }
    app.plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .manage(downloads::Waiting::default())
        .invoke_handler(tauri::generate_handler![
            set_theme,
            quit,
            #[cfg(target_os = "macos")]
            picture::picture
        ])
        .setup(|app| {
            downloads::clear_old(app.handle());
            Ok(open_window(app.handle())?)
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                // On a Mac the app stays, and its icon brings the window back.
                #[cfg(target_os = "macos")]
                hide(window);
                #[cfg(not(target_os = "macos"))]
                ask_to_quit(window.app_handle());
            }
        })
        .build(tauri::generate_context!())
        .expect("the app could not start")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            match _event {
                tauri::RunEvent::Ready => quit_event::listen(_app),
                tauri::RunEvent::Reopen { .. } => show(_app),
                _ => {}
            }
        });
}

/// Hidden in full screen, a window leaves a black screen behind: it leaves that first.
#[cfg(target_os = "macos")]
fn hide(window: &tauri::Window) {
    if !window.is_fullscreen().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    let _ = window.set_fullscreen(false);
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(900));
        let _ = window.hide();
    });
}
