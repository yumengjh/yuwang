# 参与开发

代码怎么分、笔记怎么存、编辑器怎么更新。怎么构建和安装见 [`install.md`](install.md)，功能清单见 [`features.md`](features.md)。

## 结构

```
src/
  data/        本子、笔记、设置、搜索。types.ts 里的 Repository 是存储的接口，
               indexeddb.ts 是现在的实现；以后换成 SQLite，只换这一个文件
  editor/      编辑器的接入。只有这里认识 @yumg/yueditor 和它的文档格式
    document.ts    从文档里取标题、预览、搜索用的全文、分享用的文字
    thumb.ts       列表里的缩略图
    board.ts       把画板（@yumg/yueboard）加进编辑器，接上返回和分享
    ink.ts         在文字上画（@yumg/yueboard/page），接上返回
    stickers.ts    把贴纸接进表情面板，打开制作贴纸的页面
    timetable.ts   课程表插件（@yumg/yuetimetable），交给助手整理，首页那一行写什么，从整页改笔记里的课程表
    hosting.ts     图床插件（@yumg/yueimages），图片传到自己的 GitHub 或 S3
    options.ts     每篇笔记都有的插件；公式（@yumg/yuemath）和图表（@yumg/yuemermaid）没有别的要接，就写在这里；页面背景（@yumg/yuepaper）有哪几种、续读（@yumg/yueplace）也在这里。目录（@yumg/yueoutline）每篇一个，在 screens/NotePanel.tsx
    todo.ts        待办插件（@yumg/yuetodo），从「待办」页面改笔记里的待办、添加新的
    versions.ts    版本历史存在哪里，第一个版本，随笔记一起删除
    records.ts     修改记录存在哪里、怎样同步，随笔记一起删除
    requests.ts    AI 工具要做什么、怎么决定的：存、同步、照着去做；reviewing.ts 在打开的笔记里显示它们
    assistant.ts   AI 助手（@yumg/yueagent）
    storage.ts     编辑器的插件要存的东西放在哪里；syncKept.ts 是怎样同步
    transfer.ts    导出和导入全部数据（@yumg/yueditor/transfer），把本子、贴纸、提醒这些接进去
    write.ts       不打开笔记也能改它的内容，给待办页和“接受全部”用
    sync.ts        和自己的服务器同步
    pages.ts       把一篇笔记公开成网页
    share.ts       在别的电脑上写：手机这边；guest.ts 是那台电脑，pairing.ts 是配对码和两边共用的
    editor.css     笔记怎样铺满页面：高度、字号、给顶部按钮留的空
  platform/    iOS、Android、电脑、浏览器的差别都在这里，页面代码不问自己在哪个系统上
  app/         页面栈和返回（用浏览器的历史记录）、转场、边缘滑动；宽屏上的侧栏
  screens/     首页、笔记列表、待办、笔记、最近删除、设置、选一篇笔记、我的贴纸、同步、导出和导入数据（Data）、AI 工具（Agents）、AI 的请求（Requests）、别的电脑上的那一页（Guest）；Searchable 是带搜索的页面，
               NoteList 画列表和画廊，choosing 是选择多篇
  styles/      base.css，只有这个 app 才有的样式：页面栈、笔记列表、待办、画廊、贴纸
docs/          features.md 是功能清单，float-glass-ui.md 是界面规范，ui.md 是它在
               这个 app 里的用法，desktop.md 是电脑版的设计，
               write-elsewhere.md 是在别的电脑上写的设计，public-notes.md 是把笔记公开成网页的设计，sign-in.md 是用已有的账号登录的设计（决定不做），
               yu-format.md 是另一种备份文件的设计（决定不做），server.md 是同步用的服务器，
               mcp.md 是让 AI 工具读写笔记的设计，sync.md 是插件的数据怎么存、怎么同步，
               transfer.md 是导出和导入全部数据
ios/  android/ 原生工程
desktop/       电脑版的窗口，用 Rust 写，不在下面的工作区里：构建服务器时不会带上它
Cargo.toml         Rust 的工作区，成员是 crates/ 下的每一个
crates/server/     可选的同步服务器：密钥、用户、在别的电脑上写、AI 工具、公开的笔记，和监听。同步本身在 vendor/yueditor-server
assets/icon.svg    图标的原图，scripts/icons.sh 生成所有尺寸（需要 macOS）
vendor/            编辑器和它的插件（画板、待办、剪贴板、助手）、外观、表情字体和正文字体的安装包，服务器用的四个 Rust 包的源码，见下
```

以后如果用 Rust 写给手机或网页用的性能模块，也放在 `crates/`：计算写在 `crates/core`，不碰系统接口；`crates/wasm` 和 `crates/mobile` 只是很薄的一层，分别给网页和两个原生工程调用。现在还没有这样的模块，所以也没有这几个目录。

原生代码很少：

- `ios/App/App/NotesViewController.swift`：页面占满屏幕，底边跟着键盘走；去掉系统在键盘上方加的「上一个 / 下一个 / 完成」；状态栏颜色由页面决定；键盘升降时露出的底层跟随页面的底色；触摸和随后的动画期间申请 120Hz（`Info.plist` 里也要有对应的开关）。
- `android/…/NightModePlugin.java`：让状态栏和窗口底色跟着 app 里选的主题，而不是手机的主题。
- `CutoutPlugin.swift`：用系统的主体识别抠图，做贴纸时用。只在手机上算，不联网；Android 没有各家手机都带的同类能力，所以不显示魔法棒，用手动抠图。
- `ios/App/Widget`：小组件，一个单独的 target，随 app 一起安装。它们只打开 `yuwanglu://write`、`yuwanglu://todo`，不读笔记。
- `ShareFilePlugin.swift` 和 `ShareFilePlugin.java`：把笔记里的图片、画板导出的图片、笔记的文字和 Markdown 交给系统的分享面板，网页视图自己没有下载。
- `android/…/MainActivity.java`：注册上面这些插件；页面画出来之前露出窗口底色，避免闪白。

电脑版的在 `desktop/src`，说明见 [`desktop.md`](desktop.md)：

- `main.rs`：窗口、主题、外部链接交给浏览器。退出前先问页面，等没存的字和画都写好再结束，最多等 3 秒。
- `downloads.rs`：导出的文件、图片和附件，先放进缓存，再打开系统的「存储为」。
- `menu.rs` 和 `quit_event.rs`：Mac 顶部的菜单，和程序坞里的「退出」。
- **不要改 `use_https_scheme` 和 `identifier`**：笔记按地址和标识存放，改了就看不到原来的。

Android 上旧的系统 WebView（低于 105）不支持编辑器的部分样式，`src/editor/editor.css` 末尾补了标题字号和页边距。

### 笔记怎么存

- `notes` 里是列表和搜索要用的：标题、预览、全文、缩略图、是否置顶、删除时间。启动时一次读进内存，搜索不用再读数据库。`documents` 里是文档本身，打开笔记时才读。
- 以前的笔记没有全文和缩略图，启动后在后台分批补上，不改修改时间。
- 笔记里的待办也记在 `notes` 的 `tasks` 里，每次保存时从文档重新取出，「待办」页面不用读文档。它只是副本，不同步；以前的笔记启动后补上。
- 从「待办」页面添加的进哪一篇：设置里选的（`todoNote`，不同步）；没有选，就是 `notes` 里带 `inbox` 标记的；标记没有了，就是标题叫「待办」的。标记会丢：旧版本不认识它，同步时会把它去掉。
- 从「待办」页面改一条：那篇开着，就通过它的编辑器改；没有开着，就读出文档、改好再存（`editor/todo.ts`）。同一篇一次只改一处，改的时候别处写过，就重新读。
- 删除只记下时间；超过 30 天的，下次启动时真正删除。
- 贴纸在 `stickerPacks` 和 `stickers`，用到时才读。贴纸包里记着顺序，贴纸里是图片的字节和类型。笔记里的贴纸是另外一份，在文档里。
- 历史版本在四张 `version:` 开头的表里，所有笔记共用，相同的内容只存一份。永久删除笔记时一起删除（`forgetVersions`）。
- 修改记录在 `records`，一篇笔记一行，最多 500 条；同步时一篇是一份文档，一条是一块，两台设备的合起来都在。永久删除笔记时一起删除（`forgetRecords`）。
- 编辑器的插件要存的（助手的标记、对话、记忆）在 `kept`，一条一行，app 不看里面写了什么。永久删除笔记时一起删除（`forgetKept`）。见 [`sync.md`](sync.md)。
- 数据库版本 2 加了贴纸的两张表，版本 3 加了历史版本的四张和同步的一张，版本 4 加了修改记录的一张，版本 5 加了 AI 的请求，版本 6 加了插件的 `kept`。升级只新建缺少的表，原来的笔记不动。以后再加表也这样做。
- 浏览器里可能开着几个标签页，每次写完都用 `data/tabs.ts` 告诉别的，否则旧的那一份会盖掉新的。
- **全部导出和换手机**：设置 → 数据，用编辑器的 `@yumg/yueditor/transfer`，见 [`transfer.md`](transfer.md)。加新的数据时，要么存进 `kept`（自动就有），要么在 `editor/transfer.ts` 里接上，不然备份会漏。编号要固定，图片存字节，不存临时地址。
- 缩略图取第一张图片或画板，没有时取第一张贴纸，长边 360px 的 JPEG。别的网站上的图片如果不允许读取，就没有缩略图。

## 界面

颜色、图标、悬浮按钮、菜单、确认框、列表行这些通用的部分，以及编辑器和画板的外观，都来自 `@yumg/float-glass`（浮岛），源码在编辑器仓库的 `packages/float-glass`。这个仓库里只有页面和 app 自己的样式。

按 [`docs/float-glass-ui.md`](float-glass-ui.md)「浮岛毛玻璃」规范做。改界面之前先读它，以及 [`docs/ui.md`](ui.md)：那里写了每个页面的布局、弹层和动画的规则、毛玻璃开关、键盘工具栏的时机，以及和规范不同的地方。

## 更新编辑器和外观

npm 上的编辑器（0.3.0）比这里用的旧，各个插件和浮岛还没有发布，所以先用 `vendor/` 里的安装包。要更新，在编辑器仓库依次构建好 `packages/` 下的 `float-glass`、`folio`、`board`、`todo`、`timetable`、`math`、`mermaid`、`paper`、`images`、`clipboard`、`agent` 之后：

```sh
scripts/update-editor.sh /path/to/editor-start
```

脚本也会更新 `vendor/` 下的四个 Rust 包：`yueditor-server`（同步）、`yueditor-mcp`（AI 工具）、`yueditor-render`（公开的网页）和后两个共用的 `yueditor-script`，它们是编辑器仓库里 `packages/server-rs`、`mcp-rs`、`render-rs`、`script-rs` 的副本：不要直接改这里，下次更新会被盖掉。改过服务器这部分，用 `scripts/try-mcp.mjs` 走一遍：它自己起一个服务器，同步编的笔记，再像 AI 工具那样去读、提出修改、直接改，看设备收到的对不对。app 里的同步和服务器要一起更新。

没有装的有两个。`packages/document`（文档排版和 Word）是有意不要的；它的字体 `packages/fonts` 从 2026-12-29 起装了，给[正文的字体](features.md#字体从哪里来)用。这个包没有构建这一步，很少变。`packages/loading` 在正文还没读到时占位置，这里的正文就在本机，打开就有，用不上。

等编辑器的新版本、插件和浮岛都发布到 npm 以后，把 `package.json` 里的 `file:vendor/…` 换成版本号，删掉 `vendor/` 里的安装包。`vendor/` 里的 Rust 包要留着，服务器还在用。

## 不能改的名字

以前叫“鱼忘录”。包名 `cn.yumg.yuwanglu`、数据库名和设置的键名没有跟着改：改了，手机会当成另一个 app，原来的笔记就看不到了。

## README 的截图

都是网页版画出来的，笔记是编的，不要换成真的笔记。开头的 `docs/images/ai.png` 放的是最想让人看到的：AI 的改动标在原处，由人决定。内容也是编的：导入一篇笔记，再往本机数据库的 `requests` 里写一份申请（格式见 [mcp.md](mcp.md)），打开笔记就会标出来；不是 AI 工具当场改的。等约 9 秒再拍，刚出现时的闪动和“按住 ✓ 或 ✕”的提示都要收起来。
