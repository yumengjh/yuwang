<p align="center"><img src="public/icon.svg" width="96" alt=""></p>
<h1 align="center">鱼忘</h1>
<p align="center">手机上的笔记本，像 iPhone 的备忘录一样简单。iOS 和 Android 都能用，电脑上有 Mac 和 Windows 版，也能在浏览器里打开。</p>

<p align="center">
<img src="docs/images/home.png" width="23%" alt="首页：几个本子和搜索框">
<img src="docs/images/list.png" width="23%" alt="笔记列表，按日期分组，右边有缩略图">
<img src="docs/images/note.png" width="23%" alt="一篇笔记，有待办、列表和贴纸">
<img src="docs/images/cut.png" width="23%" alt="制作贴纸：点一下背景把它去掉">
</p>

都说鱼的记忆只有七秒，所以要写下来。名字是“遗忘”的谐音。

- **只存在你的设备上。** 没有账号，也不收集任何东西。想让几台设备的笔记一样，可以用自己的服务器同步，默认关闭；内容在设备上加密后才上传。
- **打开就能写。** 几个本子、一堆笔记，写的时候键盘上方有一排工具，边写边存。
- **一份代码，手机、电脑和网页都能用。** 界面是网页（React + TypeScript），用 [Capacitor](https://capacitorjs.com) 装进手机，用 [Tauri](https://tauri.app) 装进电脑；平板和电脑上笔记占满窗口，目录在正文右边，别的笔记在左上角一点就到；编辑器是 [`@yumg/yueditor`](https://github.com/yumengjh/editor-start)。

> 这是个人项目，还在开发，没有上架应用商店，要自己编译安装。没有备份，**删除 app 会一起删掉笔记**，重要的内容请先导出 Markdown。

## 功能

| | |
| --- | --- |
| 整理 | 本子（可以选表情当图标）、置顶、排序、按日期分组、列表和画廊、缩略图、选择多篇、最近删除（保留 30 天） |
| 待办 | 给待办设日期、标重要、分步骤，收起已完成的；一页里看所有笔记的待办：今天、重要、计划、全部，可以直接勾选和添加；不想看到的本子或笔记可以不列出来 |
| 提醒 | 待办到时间、每天或每周定时、某篇笔记，由系统通知，app 关着也会响（iPhone 和 Android）；锁屏上默认不写待办的内容 |
| 查找 | 搜索所有笔记的标题和正文，包括画板里和便笺上的字；在一篇笔记里查找 |
| 写 | 标题、待办、列表、表格、图片、附件、代码、画板、数学公式、Mermaid 图表；直接在文字上手写、贴便笺、画形状，也能让 AI 画；图片可以拖角或捏合调大小、裁剪、旋转、全屏翻看；目录，点一下跳到那一节，也能直接换到别的笔记；源码、对照、预览；字数；专注模式、打字机滚动 |
| AI 助手 | 在笔记里说说、改改这一篇，或在字上做标记一起交给它；改动标成红绿黄，一处一处接受。用自己的模型密钥，不需要服务器；可以关掉 |
| 找回和防误改 | 版本历史：自动留下以前的样子，可以对比、恢复；修改记录：接受和拒绝过的每一处，谁改的、为什么；只读：全部笔记或某一篇 |
| 贴纸 | 把图片和 GIF 做成自己的贴纸：裁剪、抠图、压缩，分成几包；放进笔记后独占一行，或随意摆在文字上。iPhone 上可以自动抠出主体，在手机上完成，不联网 |
| 小组件 | iPhone 的主屏幕和锁定屏幕上都能放，「写笔记」和「添加待办」两种，点一下直接开始写 |
| 带走 | 复制全文、分享文字、复制为 Markdown、导出 Markdown 和 HTML、导出画板；导入 Markdown、HTML 和文本 |
| 同步 | 可选，端到端加密，要有自己的服务器，见 [docs/server.md](docs/server.md)。自动、手动或暂停，版本历史、贴纸和 AI 助手的内容可以不同步；模型的密钥默认不同步，可以单独打开 |
| AI 工具 | 让 Claude 这类支持 MCP 的工具读和改笔记、看和加待办、统计篇数和字数。能填密钥的用密钥，claude.ai、ChatGPT 这类在平台上登录、在 app 里点允许。每个有自己的能看的本子、能做什么（只读、先问我、放手）和有效期，看得到它最近做了什么。它要改的先标在笔记里，红绿黄看得出改了什么，一处一处接受或拒绝；也可以让它把一段提几个版本，在那一段上看着选；要删除、移动的先问你。要自己的服务器打开这个功能，默认关闭，见 [docs/server.md](docs/server.md#ai-工具) |
| 在别的电脑上写 | 手机出一个配对码，公共电脑的浏览器里输入它，就能写这一篇，两边互相看得到；到期自动断开，那台电脑上不留内容。要先打开同步 |
| 设置 | 主题、毛玻璃、液态玻璃、扫光强度、表情样式（iPhone 上可选安卓或系统）、字体（五种，每篇也可以有自己的）、每篇的页面背景（点阵、方格、横线）、字号、代码字号、段落缩进、中英文间距、排序、下拉收起键盘、收起键盘后留下常用工具、工具栏在上面、下面或隐藏（用鼠标时）、浮动工具栏、字数统计、新笔记和待办存到哪里、打开时显示首页、全部笔记、某个本子或某一篇、正文宽度（电脑上）、默认只读 |
| 返回 | 左上角的圆形按钮；iOS 从左边缘滑动；Android 用系统的返回键或手势，在首页按返回会退到后台 |

每个功能在哪里点、有什么限制，以及和备忘录相比还差什么，见 [docs/features.md](docs/features.md)。

## 运行

需要 Node.js 22 以上。编辑器的安装包已经放在 `vendor/` 里，不用另外下载。

```sh
git clone https://github.com/yumengjh/yuwang.git
cd yuwang
npm install
npm run dev        # 浏览器里开发，http://localhost:8900
npm run check      # 类型检查
npm run sync       # 构建网页并放进两个原生工程
npm run ios        # 用 Xcode 打开
npm run android    # 用 Android Studio 打开
npm run desktop    # 电脑版，开发时用
```

只想看看样子，`npm run dev` 就够了：笔记存在浏览器里，和手机上的是两份。改了网页代码以后，先 `npm run sync`，再在 Xcode 或 Android Studio 里运行。

- **iOS** 最低 17。装到自己的 iPhone：在 `scripts/local.env` 里写上 `TEAM` 和 `DEVICE`（说明在 `scripts/ios-device.sh` 开头），然后运行这个脚本。免费的开发者账号签名 7 天后过期，要重新装一次；同时最多装 3 个这样的 app。覆盖安装不会丢笔记。手机和 Mac 在同一个局域网、以前配对过，就不用插线。Mac 连着这台手机自己开的热点也算，安装包直接从 Mac 传过去，不走流量（2026-12-29 这样装过）；手机要解锁。
  - 报错 `iOS … is not installed`：Xcode 26 要有 iOS 模拟器的运行环境才肯编译，装真机也一样，有的清理工具会把它删掉。装回来：Xcode → Settings → Components，或 `xcodebuild -downloadPlatform iOS`，要占几个 GB。
  - 不想装回来，而且 `ios/` 从上次构建以后没有改过：复制上次构建的 `App.app`，把里面的 `public` 和 `capacitor.config.json` 换成 `cap copy` 之后的，加大 app 和小组件的 `CFBundleVersion`，用原来的权限先签小组件再签 app，然后安装。2026-12-28 这样装过。签名的到期时间跟着旧的包，要延长得换新的描述文件，见下一条。
  - 不装模拟器也能延长签名：在 Xcode → Settings → Accounts 登录 Apple 账号，把 `~/Library/Developer/Xcode/UserData/Provisioning Profiles` 里这个 app 和小组件的两个描述文件移开（没过期的会被一直沿用），再用下一条的命令加 `-allowProvisioningUpdates` 编译一次，就会申请到新的，从当天起 7 天。把它们分别放进旧包和小组件的 `embedded.mobileprovision`，照上一条重新签名、安装。要在 Mac 的窗口里运行。2026-12-28 这样装过。
  - 省流量：加 `-clonedSourcePackagesDirPath <以前构建的 packages> -disableAutomaticPackageResolution -skipPackageUpdates`，否则会从 GitHub 重新下载依赖。这份目录换了位置，要把 `workspace-state.json` 里的路径一起改。打开着的 Xcode 会自己在后台下载东西，登录完就退出。
  - 不想装回来，但 `ios/` 改过：代码仍然能编译，只有图标和故事板这两步要用模拟器环境，从旧包里拿。2026-12-31 这样装过，前提是图标、故事板、小组件和 `Info.plist` 都没有改：
    1. 编译，用 `-target`，不用 `-scheme`：
       ```sh
       xcodebuild -project ios/App/App.xcodeproj -target App -sdk iphoneos -configuration Debug \
         -clonedSourcePackagesDirPath build/packages -disableAutomaticPackageResolution -skipPackageUpdates \
         SYMROOT=$PWD/build/t OBJROOT=$PWD/build/t/obj CODE_SIGNING_ALLOWED=NO ENABLE_DEBUG_DYLIB=NO \
         "EXCLUDED_SOURCE_FILE_NAMES=Assets.xcassets *.storyboard" ASSETCATALOG_COMPILER_APPICON_NAME= build
       ```
    2. 复制上次装过的 `App.app`，换掉三样：编译出来的可执行文件 `App`、`cap copy` 之后的 `public` 和 `capacitor.config.json`。图标、故事板、`Info.plist` 和描述文件都留旧包的。
    3. 加大 app 和小组件的 `CFBundleVersion`；用 `codesign -d --entitlements` 取出旧包的权限，依次签 `Frameworks`、小组件、app，再安装。签名要在 Mac 的窗口里运行（`open` 一个 `.command`），通过 ssh 签会失败。
    4. 到期时间仍然跟着旧包的描述文件。
  - 往 `project.pbxproj` 里加文件时，编号先查有没有用过：重了不会报错，只是新文件不参加编译。
- **Android** 最低 7.0（API 24），系统 WebView 实测过 95 版，更旧的没有测过。用 Java 21 构建：`scripts/android-build.sh`，安装包在 `android/app/build/outputs/apk/debug/`。
- **热更新**：手机和电脑在同一个网络时，`LIVE_URL=http://电脑的地址:8900 npx cap copy` 再安装，app 就会打开开发服务器上的页面。这时的笔记和正式版不在一处，因为网址不同。改回来：`npx cap copy` 再安装。

## 电脑版

需要 Rust 1.85 以上；Mac 上还要 Xcode 的命令行工具，Windows 上要 Visual Studio 的 C++ 生成工具。每个系统的安装包要在那个系统上构建：

```sh
npm run desktop:build -- --bundles app    # Mac，结果在 desktop/target/release/bundle/macos/
npm run desktop:build                     # 做成安装包：Mac 是 .dmg，Windows 是 .exe
```

也可以在 GitHub 上手动运行「电脑版」这个流程（`.github/workflows/desktop.yml`），两个系统各出一份。设计和测法见 [docs/desktop.md](docs/desktop.md)。

- **Mac** 最低 13。**Windows** 10 和 11，还没有实际运行过。页面用系统自带的网页视图显示，Mac 上是 WebKit，Windows 上是 WebView2。
- 没有用开发者账号签名。自己构建的可以直接打开；从别处下载的，Mac 要在「系统设置 → 隐私与安全性」里允许，Windows 会提醒一次。
- 笔记存在这台电脑上，和浏览器里的不是同一份，开发时（`npm run desktop`）看到的也是另一份。覆盖安装不会丢。

## 网页版

```sh
npm run build      # 结果在 dist/，全是静态文件
npx vite preview   # 在自己电脑上看构建的结果
```

把 `dist/` 整个目录放到任何能提供静态文件的服务器上就行，不需要下面的同步服务器。两个都用时放在同一个域名最省事，配法见 [docs/server.md](docs/server.md#网页版放在同一个域名)。

- **要用 `https://`。** `localhost` 例外。用 `http://` 时没有版本历史，不能分享文字，也不能安装成应用。
- 要放在域名的根目录，放在子目录里打不开：图标、小鱼和 `manifest.webmanifest` 用的都是从根开始的地址。
- 页面之间切换不改变网址，所以不用配置重写规则。
- `assets/` 里的文件名带哈希，可以长期缓存；`index.html` 不要缓存，否则更新了也看不到。
- 笔记存在每个人自己的浏览器里，服务器上没有。**定下网址之后不要换**：换了域名、端口或协议，浏览器就当成另一个网站，原来的笔记看不到。

笔记什么时候会被浏览器清掉，见 [docs/features.md](docs/features.md#网页版)。

## 服务器（可选）

想让几台设备的笔记保持一样，可以自己运行一个小服务器：`crates/server`，用 Rust 写的，一个程序加一个 SQLite 文件，空闲时占不到 4 MB 内存（在 Mac 上测的）。不用它，app 的功能一样不少。

笔记在设备上加密后才上传，没有密码，管服务器的人也打不开（建了 AI 工具时有例外，见 [docs/server.md](docs/server.md#ai-工具)）；忘了密码，服务器上的那份谁也找不回来，设备上的不受影响。构建、密钥、HTTPS 和备份见 [docs/server.md](docs/server.md)。装好以后，更新网页和服务器用 [`scripts/deploy.sh`](docs/server.md#用脚本更新)。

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

电脑版的在 `desktop/src`，说明见 [docs/desktop.md](docs/desktop.md)：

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
- 编辑器的插件要存的（助手的标记、对话、记忆）在 `kept`，一条一行，app 不看里面写了什么。永久删除笔记时一起删除（`forgetKept`）。见 [docs/sync.md](docs/sync.md)。
- 数据库版本 2 加了贴纸的两张表，版本 3 加了历史版本的四张和同步的一张，版本 4 加了修改记录的一张，版本 5 加了 AI 的请求，版本 6 加了插件的 `kept`。升级只新建缺少的表，原来的笔记不动。以后再加表也这样做。
- 浏览器里可能开着几个标签页，每次写完都用 `data/tabs.ts` 告诉别的，否则旧的那一份会盖掉新的。
- **全部导出和换手机**：设置 → 数据，用编辑器的 `@yumg/yueditor/transfer`，见 [docs/transfer.md](docs/transfer.md)。加新的数据时，要么存进 `kept`（自动就有），要么在 `editor/transfer.ts` 里接上，不然备份会漏。编号要固定，图片存字节，不存临时地址。
- 缩略图取第一张图片或画板，没有时取第一张贴纸，长边 360px 的 JPEG。别的网站上的图片如果不允许读取，就没有缩略图。

## 界面

颜色、图标、悬浮按钮、菜单、确认框、列表行这些通用的部分，以及编辑器和画板的外观，都来自 `@yumg/float-glass`（浮岛），源码在编辑器仓库的 `packages/float-glass`。这个仓库里只有页面和 app 自己的样式。

按 [`docs/float-glass-ui.md`](docs/float-glass-ui.md)「浮岛毛玻璃」规范做。改界面之前先读它，以及 [`docs/ui.md`](docs/ui.md)：那里写了每个页面的布局、弹层和动画的规则、毛玻璃开关、键盘工具栏的时机，以及和规范不同的地方。

## 更新编辑器和外观

键盘工具栏等功能还没有发布到 npm（0.2.2 没有），各个插件和浮岛也还没有发布，所以先用 `vendor/` 里的安装包。要更新，在编辑器仓库依次构建好 `packages/` 下的 `float-glass`、`folio`、`board`、`todo`、`timetable`、`math`、`mermaid`、`paper`、`images`、`clipboard`、`agent` 之后：

```sh
scripts/update-editor.sh /path/to/editor-start
```

脚本也会更新 `vendor/` 下的四个 Rust 包：`yueditor-server`（同步）、`yueditor-mcp`（AI 工具）、`yueditor-render`（公开的网页）和后两个共用的 `yueditor-script`，它们是编辑器仓库里 `packages/server-rs`、`mcp-rs`、`render-rs`、`script-rs` 的副本：不要直接改这里，下次更新会被盖掉。改过服务器这部分，用 `scripts/try-mcp.mjs` 走一遍：它自己起一个服务器，同步编的笔记，再像 AI 工具那样去读、提出修改、直接改，看设备收到的对不对。app 里的同步和服务器要一起更新。

没有装的有两个。`packages/document`（文档排版和 Word）是有意不要的；它的字体 `packages/fonts` 从 2026-12-29 起装了，给[正文的字体](docs/features.md#字体从哪里来)用。这个包没有构建这一步，很少变。`packages/loading` 在正文还没读到时占位置，这里的正文就在本机，打开就有，用不上。

等 npm 上有 0.3.0 以后，把 `package.json` 里的 `file:vendor/…` 换成版本号，删掉 `vendor/` 里的安装包。`vendor/` 里的 Rust 包要留着，服务器还在用。

## 说明

- 以前叫“鱼忘录”。包名 `cn.yumg.yuwanglu`、数据库名和设置的键名没有跟着改：改了，手机会当成另一个 app，原来的笔记就看不到了。
- 安卓样式的表情是 [Noto Color Emoji](https://github.com/googlefonts/noto-emoji)，按 SIL Open Font License 1.1 授权，许可证在 `vendor/yumg-yueditor-emoji.tgz` 里。
- 正文的宋体、仿宋、楷体是[思源宋体](https://github.com/adobe-fonts/source-han-serif)、[朱雀仿宋](https://github.com/TrionesType/zhuque)、[霞鹜文楷](https://github.com/lxgw/LxgwWenKai)，同样按 SIL Open Font License 1.1 授权，许可证在 `vendor/yumg-yuedoc-fonts.tgz` 里。
- 编辑器、画板和浮岛来自 [editor-start](https://github.com/yumengjh/editor-start)，MIT 许可证。
- 和 Apple 没有关系；“备忘录”只用来说明它像什么。

## 许可证

[MIT](LICENSE)。安卓样式的表情字体除外，见上。
