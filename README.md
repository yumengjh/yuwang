# 鱼忘

手机上的笔记本，功能对齐 iPhone 的备忘录：几个本子、一堆笔记、写的时候键盘上方有一排工具。鱼的记忆只有七秒，所以要写下来。名字是“遗忘”的谐音。

> 以前叫“鱼忘录”。包名 `cn.yumg.yuwanglu`、数据库名和设置的键名都没有跟着改：改了，手机会当成另一个 app，原来的笔记就看不到了。

界面是一套网页代码（React + TypeScript），用 [Capacitor](https://capacitorjs.com) 装进 iOS 和 Android。编辑器是 [`@yumg/yueditor`](https://github.com/yumengjh/editor-start)。

## 功能

- **本子**：新建、改名、换颜色、删除（会先确认，里面的笔记移到「最近删除」；至少留一个）。首页还有「全部笔记」。
- **笔记列表**：按修改时间、创建时间或标题排序，前两种会按「今天 / 昨天 / …」分组；左滑一行或长按可以移动、删除，右拉置顶。有图片或画板的显示缩略图。「更多」里可以换成画廊，也可以关掉日期分组。
- **置顶**：在列表最上面单独一组，每种排序都一样。
- **搜索**：首页和列表的底部。标题和正文都找，几个词用空格隔开，要全部出现；可以只看带待办、图片、画板或附件的笔记。在本子里搜索时，先找这个本子，可以换成全部笔记。
- **选择多篇**：「更多」→ 选择笔记，一起移动或删除。
- **最近删除**：删除的笔记保留 30 天，可以恢复或永久删除。打开看时是只读的。删除后 6 秒内也可以直接撤销。
- **写笔记**：第一行是标题。边写边自动存，退到后台前也会存。什么都没写的新笔记不会留下。
- **画板**：写笔记时点“＋” → 画板，全屏手写、贴便笺、画形状、放图片，内容留在笔记里；可以导出 PNG 或 SVG，交给系统分享。
- **笔记的「更多」**：置顶、在笔记中查找、移动、分享文字、导出 Markdown、删除。
- **设置**：主题（自动 / 浅色 / 深色）、毛玻璃（打开 / 关闭）、下拉工具栏收起键盘（打开 / 关闭）、正文字体、正文字号、新笔记存到哪个本子、排序方式。
- **返回**：左上角的圆形按钮；iOS 从左边缘滑动；Android 用系统的返回键或手势，在首页按返回会退到后台。

所有内容只存在这台设备上（IndexedDB）。删除 app 会一起删除，目前没有同步和备份，要留一份可以导出 Markdown。备忘录里有、这里还没有做的：同步、锁定（面容 ID）、标签和智能文件夹、扫描文稿、录音、协作。

## 运行

```sh
npm install
npm run dev        # 浏览器里开发，http://localhost:8900
npm run check      # 类型检查
npm run sync       # 构建网页并放进两个原生工程
npm run ios        # 用 Xcode 打开
npm run android    # 用 Android Studio 打开
```

改了网页代码以后，先 `npm run sync`，再在 Xcode 或 Android Studio 里运行。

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
    editor.css     编辑器在 app 里的外观：颜色、键盘工具栏、菜单
  platform/    iOS、Android、浏览器的差别都在这里，页面代码不问自己在哪个系统上
  app/         页面栈和返回（用浏览器的历史记录）、转场、边缘滑动
  screens/     首页、笔记列表、笔记、最近删除、设置；Searchable 是带搜索的页面，
               NoteList 画列表和画廊，choosing 是选择多篇
  ui/          悬浮按钮、弹层和菜单、确认框、分段选择、列表行、提示条、图标
  styles/      base.css，两个系统用同一套外观
docs/          float-glass-ui.md 是界面规范，ui.md 是它在这个 app 里的用法
ios/  android/ 原生工程
assets/icon.svg    图标的原图，scripts/icons.sh 生成所有尺寸（需要 macOS）
vendor/            编辑器的安装包，见下
```

原生代码很少：

- `ios/App/App/NotesViewController.swift`：页面占满屏幕，底边跟着键盘走；去掉系统在键盘上方加的「上一个 / 下一个 / 完成」；状态栏颜色由页面决定；键盘升降时露出的底层跟随页面的底色；触摸和随后的动画期间申请 120Hz（`Info.plist` 里也要有对应的开关）。
- `android/…/NightModePlugin.java`：让状态栏和窗口底色跟着 app 里选的主题，而不是手机的主题。
- `ShareFilePlugin.swift` 和 `ShareFilePlugin.java`：把画板导出的图片、笔记的文字和 Markdown 交给系统的分享面板，网页视图自己没有下载。
- `android/…/MainActivity.java`：注册上面这些插件；页面画出来之前露出窗口底色，避免闪白。

Android 上旧的系统 WebView（低于 105）不支持编辑器的部分样式，`src/editor/editor.css` 末尾补了标题字号和页边距。

### 笔记怎么存

- `notes` 里是列表和搜索要用的：标题、预览、全文、缩略图、是否置顶、删除时间。启动时一次读进内存，搜索不用再读数据库。`documents` 里是文档本身，打开笔记时才读。
- 以前的笔记没有全文和缩略图，启动后在后台分批补上，不改修改时间。
- 删除只记下时间；超过 30 天的，下次启动时真正删除。
- 缩略图取第一张图片或画板，长边 360px 的 JPEG。别的网站上的图片如果不允许读取，就没有缩略图。

## 界面

按 [`docs/float-glass-ui.md`](docs/float-glass-ui.md)「浮岛毛玻璃」规范做。改界面之前先读它，以及 [`docs/ui.md`](docs/ui.md)：那里写了每个页面的布局、弹层和动画的规则、毛玻璃开关、键盘工具栏的时机，以及和规范不同的地方。

## 更新编辑器

键盘工具栏等功能还没有发布到 npm（0.2.2 没有），画板也还没有发布，所以先用 `vendor/` 里的 `yumg-yueditor.tgz` 和 `yumg-yueboard.tgz`。要更新，在编辑器仓库构建好 `packages/folio` 和 `packages/board` 之后：

```sh
scripts/update-editor.sh /path/to/editor-start
```

等 npm 上有 0.3.0 以后，把 `package.json` 里的 `file:vendor/…` 换成版本号，删掉 `vendor/`。
