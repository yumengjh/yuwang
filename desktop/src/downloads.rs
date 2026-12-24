//! Exports, pictures and attachments: a web view has no downloads of its own.
//! Each goes into a folder of the app first; then the system asks where to keep it.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::{fs, io};

use tauri::webview::DownloadEvent;
use tauri::{AppHandle, Manager, Webview};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

/// Where each download is written, by its address: on a Mac the end does not say.
#[derive(Default)]
pub struct Waiting(Mutex<HashMap<String, PathBuf>>);

fn folder(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_cache_dir()?.join("downloads"))
}

/// What was left as the app ended while the system still asked.
pub fn clear_old(app: &AppHandle) {
    if let Ok(folder) = folder(app) {
        let _ = fs::remove_dir_all(folder);
    }
}

/// False: it is not downloaded.
pub fn ask_where(webview: Webview, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { url, destination } => begin(&webview, url.as_str(), destination).is_ok(),
        DownloadEvent::Finished { url, success, .. } => {
            let waiting = webview.state::<Waiting>().0.lock().unwrap().remove(url.as_str());
            if let Some(file) = waiting {
                finish(&webview, file, success);
            }
            true
        }
        _ => true,
    }
}

fn begin(webview: &Webview, url: &str, destination: &mut PathBuf) -> tauri::Result<()> {
    static COUNT: AtomicU32 = AtomicU32::new(0);
    let name = destination.file_name().unwrap_or("文件".as_ref()).to_owned();
    // A folder for each, as two files may have the same name.
    let folder = folder(webview.app_handle())?.join(COUNT.fetch_add(1, Ordering::Relaxed).to_string());
    fs::create_dir_all(&folder)?;
    *destination = folder.join(name);
    webview.state::<Waiting>().0.lock().unwrap().insert(url.to_owned(), destination.clone());
    Ok(())
}

fn finish(webview: &Webview, file: PathBuf, success: bool) {
    let app = webview.app_handle().clone();
    let failed = {
        let app = app.clone();
        move || app.dialog().message("文件没有存好，请再试一次").kind(MessageDialogKind::Error).show(|_| {})
    };
    if !success {
        clear(&file);
        return failed();
    }
    let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut dialog = app.dialog().file().set_file_name(name);
    if let Some(window) = app.get_webview_window(crate::MAIN) {
        dialog = dialog.set_parent(&window);
    }
    dialog.save_file(move |chosen| {
        // None: closed without a choice.
        let kept = match chosen.map(|to| to.into_path()) {
            Some(Ok(to)) => fs::copy(&file, to).map(|_| ()),
            Some(Err(error)) => Err(io::Error::other(error)),
            None => Ok(()),
        };
        clear(&file);
        if kept.is_err() {
            failed();
        }
    });
}

fn clear(file: &std::path::Path) {
    if let Some(folder) = file.parent() {
        let _ = fs::remove_dir_all(folder);
    }
}
