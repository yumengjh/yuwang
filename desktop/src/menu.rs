//! The bar at the top of a Mac's screen. Copying and pasting by keys needs it.

use tauri::menu::{AboutMetadata, Menu, MenuBuilder, MenuItem, PredefinedMenuItem as Item, SubmenuBuilder};
use tauri::{AppHandle, Wry};

/// Not the system's own: that one ends the app without asking the pages.
pub const QUIT: &str = "quit";

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let about = AboutMetadata { version: Some(app.package_info().version.to_string()), ..Default::default() };
    let main = SubmenuBuilder::new(app, "鱼忘")
        .item(&Item::about(app, Some("关于鱼忘"), Some(about))?)
        .separator()
        .item(&Item::hide(app, Some("隐藏鱼忘"))?)
        .item(&Item::hide_others(app, Some("隐藏其他"))?)
        .item(&Item::show_all(app, Some("全部显示"))?)
        .separator()
        .item(&MenuItem::with_id(app, QUIT, "退出鱼忘", true, Some("Cmd+Q"))?)
        .build()?;
    let edit = SubmenuBuilder::new(app, "编辑")
        .item(&Item::undo(app, Some("撤销"))?)
        .item(&Item::redo(app, Some("重做"))?)
        .separator()
        .item(&Item::cut(app, Some("剪切"))?)
        .item(&Item::copy(app, Some("拷贝"))?)
        .item(&Item::paste(app, Some("粘贴"))?)
        .item(&Item::select_all(app, Some("全选"))?)
        .build()?;
    let window = SubmenuBuilder::new(app, "窗口")
        .item(&Item::minimize(app, Some("最小化"))?)
        .item(&Item::maximize(app, Some("缩放"))?)
        .item(&Item::fullscreen(app, Some("全屏"))?)
        .separator()
        .item(&Item::close_window(app, Some("关闭"))?)
        .build()?;
    MenuBuilder::new(app).items(&[&main, &edit, &window]).build()
}
