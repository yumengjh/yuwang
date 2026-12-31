//! The page as it is in the window now: it cannot see itself, and a menu of
//! liquid glass bends what lies behind it. The picture goes to the page alone.

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{AnyThread, MainThreadMarker};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSImageCompressionFactor};
use objc2_foundation::{NSDictionary, NSError, NSNumber};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use tauri::async_runtime::channel;
use tauri::ipc::Response;
use tauri::WebviewWindow;

/// Seen through frosted glass, more would not be noticed.
const QUALITY: f64 = 0.7;

fn jpeg(image: &NSImage) -> Option<Vec<u8>> {
    // SAFETY: no rectangle is proposed, and there are no hints.
    let pixels = unsafe { image.CGImageForProposedRect_context_hints(std::ptr::null_mut(), None, None) }?;
    let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &pixels);
    let quality: Retained<AnyObject> = NSNumber::new_f64(QUALITY).into();
    // SAFETY: the key takes a number.
    let data = unsafe {
        let options = NSDictionary::from_retained_objects(&[NSImageCompressionFactor], &[quality]);
        bitmap.representationUsingType_properties(NSBitmapImageFileType::JPEG, &options)
    }?;
    Some(data.to_vec())
}

/// A JPEG, with half of the window's pixels on a Retina screen.
#[tauri::command]
pub async fn picture(window: WebviewWindow) -> Result<Response, String> {
    let (answer, mut picture) = channel(1);
    window
        .with_webview(move |view| {
            let Some(main) = MainThreadMarker::new() else { return };
            // SAFETY: on a Mac this is the window's WKWebView, and this is the main thread.
            let page: &WKWebView = unsafe { &*view.inner().cast() };
            let done = RcBlock::new(move |image: *mut NSImage, _: *mut NSError| {
                // SAFETY: null, or an image that lives as long as this block runs.
                let _ = answer.try_send(unsafe { image.as_ref() }.and_then(jpeg));
            });
            unsafe {
                let options = WKSnapshotConfiguration::new(main);
                options.setSnapshotWidth(Some(&NSNumber::new_f64(page.bounds().size.width / 2.0)));
                // Not the next picture, in which the menu would be already.
                options.setAfterScreenUpdates(false);
                page.takeSnapshotWithConfiguration_completionHandler(Some(&options), &done);
            }
        })
        .map_err(|error| error.to_string())?;
    picture.recv().await.flatten().map(Response::new).ok_or_else(|| "No picture".into())
}
