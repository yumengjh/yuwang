//! "Quit" in the Dock, and logging out: the system sends the app an event, and
//! AppKit would end it there and then. Here the pages are asked first.

use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::{define_class, msg_send, sel, AnyThread};
use objc2_foundation::{NSAppleEventDescriptor, NSAppleEventManager, NSObject};
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

define_class!(
    #[unsafe(super(NSObject))]
    struct Handler;

    impl Handler {
        #[unsafe(method(quit:reply:))]
        fn quit(&self, _event: &NSAppleEventDescriptor, _reply: &NSAppleEventDescriptor) {
            if let Some(app) = APP.get() {
                crate::ask_to_quit(app);
            }
        }
    }
);

/// Once the app runs: AppKit puts its own handler there as it starts.
pub fn listen(app: &AppHandle) {
    if APP.set(app.clone()).is_err() {
        return;
    }
    let (class, id) = (u32::from_be_bytes(*b"aevt"), u32::from_be_bytes(*b"quit"));
    // The manager does not keep the handler alive: it stays as long as the app.
    unsafe {
        let handler: Retained<Handler> = msg_send![Handler::alloc(), init];
        let handler = Retained::into_raw(handler);
        let manager = NSAppleEventManager::sharedAppleEventManager();
        let _: () = msg_send![&*manager, setEventHandler: &*handler, andSelector: sel!(quit:reply:), forEventClass: class, andEventID: id];
    }
}
