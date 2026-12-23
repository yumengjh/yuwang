# 鱼忘录

手机上的笔记本：几个本子、一堆笔记、写的时候键盘上方有一排工具。鱼的记忆只有七秒，所以要写下来。

界面是一套网页代码（React + TypeScript），用 [Capacitor](https://capacitorjs.com) 装进 iOS 和 Android。编辑器是 [`@yumg/yueditor`](https://github.com/yumengjh/editor-start)。

## 功能

- **本子**：新建、改名、换颜色、删除（连同里面的笔记，会先确认；至少留一个）。首页还有「全部笔记」。
- **笔记列表**：按修改时间、创建时间或标题排序，前两种会按「今天 / 昨天 / …」分组；左滑一行或长按可以移动、删除，删除后 6 秒内可以撤销。
- **写笔记**：第一行是标题。边写边自动存，退到后台前也会存。什么都没写的新笔记不会留下。
- **设置**：主题（自动 / 浅色 / 深色）、毛玻璃（打开 / 关闭）、下拉工具栏收起键盘（打开 / 关闭）、正文字体、正文字号、新笔记存到哪个本子、排序方式。
- **返回**：左上角的圆形按钮；iOS 从左边缘滑动；Android 用系统的返回键或手势，在首页按返回会退到后台。

所有内容只存在这台设备上（IndexedDB）。删除 app 会一起删除，目前没有同步、备份和导出。搜索、置顶、最近删除、加密也还没有做。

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
  data/        本子、笔记、设置。types.ts 里的 Repository 是存储的接口，
               indexeddb.ts 是现在的实现；以后换成 SQLite 或同步，只换这一个文件
  editor/      编辑器的接入。只有这里认识 @yumg/yueditor 和它的文档格式
    editor.css     编辑器在 app 里的外观：颜色、键盘工具栏、菜单
  platform/    iOS、Android、浏览器的差别都在这里，页面代码不问自己在哪个系统上
  app/         页面栈和返回（用浏览器的历史记录）、转场、边缘滑动
  screens/     首页、笔记列表、笔记、设置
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
- `android/…/MainActivity.java`：注册上面这个插件；页面画出来之前露出窗口底色，避免闪白。

Android 上旧的系统 WebView（低于 105）不支持编辑器的部分样式，`src/editor/editor.css` 末尾补了标题字号和页边距。

## 界面

按 [`docs/float-glass-ui.md`](docs/float-glass-ui.md)「浮岛毛玻璃」规范做。改界面之前先读它，以及 [`docs/ui.md`](docs/ui.md)：那里写了每个页面的布局、弹层和动画的规则、毛玻璃开关、键盘工具栏的时机，以及和规范不同的地方。

## 更新编辑器

键盘工具栏等功能还没有发布到 npm（0.2.2 没有），所以先用 `vendor/yumg-yueditor.tgz`。要更新，在编辑器仓库构建好之后：

```sh
scripts/update-editor.sh /path/to/editor-start
```

等 npm 上有 0.3.0 以后，把 `package.json` 里的 `file:vendor/…` 换成版本号，删掉 `vendor/`。
