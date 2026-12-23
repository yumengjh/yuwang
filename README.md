<p align="center"><img src="public/icon.svg" width="96" alt=""></p>
<h1 align="center">鱼忘</h1>
<p align="center">手机上的笔记本，像 iPhone 的备忘录一样简单。iOS 和 Android 都能用。</p>

<p align="center">
<img src="docs/images/home.png" width="23%" alt="首页：几个本子和搜索框">
<img src="docs/images/list.png" width="23%" alt="笔记列表，按日期分组，右边有缩略图">
<img src="docs/images/note.png" width="23%" alt="一篇笔记，有待办、列表和贴纸">
<img src="docs/images/cut.png" width="23%" alt="制作贴纸：点一下背景把它去掉">
</p>

都说鱼的记忆只有七秒，所以要写下来。名字是“遗忘”的谐音。

- **只存在你的手机上。** 没有账号，笔记不上传，也不收集任何东西。
- **打开就能写。** 几个本子、一堆笔记，写的时候键盘上方有一排工具，边写边存。
- **一份代码，两个系统。** 界面是网页（React + TypeScript），用 [Capacitor](https://capacitorjs.com) 装进手机；编辑器是 [`@yumg/yueditor`](https://github.com/yumengjh/editor-start)。

> 这是个人项目，还在开发，没有上架应用商店，要自己编译安装。没有同步和备份，**删除 app 会一起删掉笔记**，重要的内容请先导出 Markdown。

## 功能

| | |
| --- | --- |
| 整理 | 本子（可以选表情当图标）、置顶、排序、按日期分组、列表和画廊、缩略图、选择多篇、最近删除（保留 30 天） |
| 查找 | 搜索所有笔记的标题和正文，包括画板里的字；在一篇笔记里查找 |
| 写 | 标题、待办、列表、表格、图片、附件、代码、画板 |
| 贴纸 | 把图片和 GIF 做成自己的贴纸：裁剪、抠图、压缩，分成几包；放进笔记后独占一行，或随意摆在文字上。iPhone 上可以自动抠出主体，在手机上完成，不联网 |
| 带走 | 分享文字、导出 Markdown、导出画板 |
| 设置 | 主题、毛玻璃、表情样式（iPhone 上可选安卓或系统）、字体、字号、排序、下拉收起键盘、新笔记存到哪个本子 |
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
```

只想看看样子，`npm run dev` 就够了：笔记存在浏览器里，和手机上的是两份。改了网页代码以后，先 `npm run sync`，再在 Xcode 或 Android Studio 里运行。

- **iOS** 最低 17。装到自己的 iPhone：在 `scripts/local.env` 里写上 `TEAM` 和 `DEVICE`（说明在 `scripts/ios-device.sh` 开头），然后运行这个脚本。免费的开发者账号签名 7 天后过期，要重新装一次；同时最多装 3 个这样的 app。覆盖安装不会丢笔记。
- **Android** 最低 7.0（API 24），系统 WebView 实测过 95 版，更旧的没有测过。用 Java 21 构建：`scripts/android-build.sh`，安装包在 `android/app/build/outputs/apk/debug/`。
- **热更新**：手机和电脑在同一个网络时，`LIVE_URL=http://电脑的地址:8900 npx cap copy` 再安装，app 就会打开开发服务器上的页面。这时的笔记和正式版不在一处，因为网址不同。改回来：`npx cap copy` 再安装。

## 结构

```
src/
  data/        本子、笔记、设置、搜索。types.ts 里的 Repository 是存储的接口，
               indexeddb.ts 是现在的实现；以后换成 SQLite 或同步，只换这一个文件
  editor/      编辑器的接入。只有这里认识 @yumg/yueditor 和它的文档格式
    document.ts    从文档里取标题、预览、搜索用的全文、分享用的文字
    thumb.ts       列表里的缩略图
    board.ts       把画板（@yumg/yueboard）加进编辑器，接上返回和分享
    stickers.ts    把贴纸接进表情面板，打开制作贴纸的页面
    editor.css     笔记怎样铺满页面：高度、字号、给顶部按钮留的空
  platform/    iOS、Android、浏览器的差别都在这里，页面代码不问自己在哪个系统上
  app/         页面栈和返回（用浏览器的历史记录）、转场、边缘滑动
  screens/     首页、笔记列表、笔记、最近删除、设置、我的贴纸；Searchable 是带搜索的页面，
               NoteList 画列表和画廊，choosing 是选择多篇
  styles/      base.css，只有这个 app 才有的样式：页面栈、笔记列表、画廊、贴纸
docs/          features.md 是功能清单，float-glass-ui.md 是界面规范，
               ui.md 是它在这个 app 里的用法
ios/  android/ 原生工程
assets/icon.svg    图标的原图，scripts/icons.sh 生成所有尺寸（需要 macOS）
vendor/            编辑器、画板、外观和表情字体的安装包，见下
```

原生代码很少：

- `ios/App/App/NotesViewController.swift`：页面占满屏幕，底边跟着键盘走；去掉系统在键盘上方加的「上一个 / 下一个 / 完成」；状态栏颜色由页面决定；键盘升降时露出的底层跟随页面的底色；触摸和随后的动画期间申请 120Hz（`Info.plist` 里也要有对应的开关）。
- `android/…/NightModePlugin.java`：让状态栏和窗口底色跟着 app 里选的主题，而不是手机的主题。
- `CutoutPlugin.swift`：用系统的主体识别抠图，做贴纸时用。只在手机上算，不联网；Android 没有各家手机都带的同类能力，所以不显示魔法棒，用手动抠图。
- `ShareFilePlugin.swift` 和 `ShareFilePlugin.java`：把画板导出的图片、笔记的文字和 Markdown 交给系统的分享面板，网页视图自己没有下载。
- `android/…/MainActivity.java`：注册上面这些插件；页面画出来之前露出窗口底色，避免闪白。

Android 上旧的系统 WebView（低于 105）不支持编辑器的部分样式，`src/editor/editor.css` 末尾补了标题字号和页边距。

### 笔记怎么存

- `notes` 里是列表和搜索要用的：标题、预览、全文、缩略图、是否置顶、删除时间。启动时一次读进内存，搜索不用再读数据库。`documents` 里是文档本身，打开笔记时才读。
- 以前的笔记没有全文和缩略图，启动后在后台分批补上，不改修改时间。
- 删除只记下时间；超过 30 天的，下次启动时真正删除。
- 贴纸在 `stickerPacks` 和 `stickers`，用到时才读。贴纸包里记着顺序，贴纸里是图片的字节和类型。笔记里的贴纸是另外一份，在文档里。
- 数据库版本 2 加了贴纸的两张表。升级只新建缺少的表，原来的笔记不动。以后再加表也这样做。
- **以后的全部导出和换手机**：还没有做，但内容都能从 `Repository` 读出来（`load`、`readDocument`、`loadStickers`），编号固定，图片存字节，不存临时地址；加新的数据时也要这样，并放进这个接口。不在里面的只有设置（`localStorage`）。
- 缩略图取第一张图片或画板，没有时取第一张贴纸，长边 360px 的 JPEG。别的网站上的图片如果不允许读取，就没有缩略图。

## 界面

颜色、图标、悬浮按钮、菜单、确认框、列表行这些通用的部分，以及编辑器和画板的外观，都来自 `@yumg/float-glass`（浮岛），源码在编辑器仓库的 `packages/float-glass`。这个仓库里只有页面和 app 自己的样式。

按 [`docs/float-glass-ui.md`](docs/float-glass-ui.md)「浮岛毛玻璃」规范做。改界面之前先读它，以及 [`docs/ui.md`](docs/ui.md)：那里写了每个页面的布局、弹层和动画的规则、毛玻璃开关、键盘工具栏的时机，以及和规范不同的地方。

## 更新编辑器和外观

键盘工具栏等功能还没有发布到 npm（0.2.2 没有），画板和浮岛也还没有发布，所以先用 `vendor/` 里的安装包。要更新，在编辑器仓库构建好 `packages/folio`、`packages/board` 和 `packages/float-glass` 之后：

```sh
scripts/update-editor.sh /path/to/editor-start
```

等 npm 上有 0.3.0 以后，把 `package.json` 里的 `file:vendor/…` 换成版本号，删掉 `vendor/`。

## 说明

- 以前叫“鱼忘录”。包名 `cn.yumg.yuwanglu`、数据库名和设置的键名没有跟着改：改了，手机会当成另一个 app，原来的笔记就看不到了。
- 安卓样式的表情是 [Noto Color Emoji](https://github.com/googlefonts/noto-emoji)，按 SIL Open Font License 1.1 授权，许可证在 `vendor/yumg-yueditor-emoji.tgz` 里。
- 编辑器、画板和浮岛来自 [editor-start](https://github.com/yumengjh/editor-start)，MIT 许可证。
- 和 Apple 没有关系；“备忘录”只用来说明它像什么。

## 许可证

[MIT](LICENSE)。安卓样式的表情字体除外，见上。
