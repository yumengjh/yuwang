# 安装和构建

怎么自己构建鱼忘，装到手机、电脑，或者放到自己的网站上。只想用的话，不用构建：打开[网页版](https://bw.yumg.cn/)，或下载[现成的安装包](https://github.com/yumengjh/yuwang/releases)。

手机上先准备好网页：改了网页代码以后，运行 `npm run sync`（构建网页并放进两个原生工程），再在 Xcode 或 Android Studio 里运行，否则装上去的还是旧页面。

## iPhone

最低 17。装到自己的 iPhone：在 `scripts/local.env` 里写上 `TEAM` 和 `DEVICE`（说明在 `scripts/ios-device.sh` 开头），然后运行这个脚本。免费的开发者账号签名 7 天后过期，要重新装一次；同时最多装 3 个这样的 app。覆盖安装不会丢笔记。手机和 Mac 在同一个局域网、以前配对过，就不用插线。Mac 连着这台手机自己开的热点也算，安装包直接从 Mac 传过去，不走流量（2026-12-29 这样装过）；手机要解锁。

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

## Android

最低 7.0（API 24），系统 WebView 实测过 95 版，更旧的没有测过。用 Java 21 构建：`scripts/android-build.sh`，安装包在 `android/app/build/outputs/apk/debug/`。

## 手机上边改边看

手机和电脑在同一个网络时，`LIVE_URL=http://电脑的地址:8900 npx cap copy` 再安装，app 就会打开开发服务器上的页面。这时的笔记和正式版不在一处，因为网址不同。改回来：`npx cap copy` 再安装。

## 电脑版

需要 Rust 1.85 以上；Mac 上还要 Xcode 的命令行工具，Windows 上要 Visual Studio 的 C++ 生成工具。每个系统的安装包要在那个系统上构建：

```sh
npm run desktop:build -- --bundles app    # Mac，结果在 desktop/target/release/bundle/macos/
npm run desktop:build                     # 做成安装包：Mac 是 .dmg，Windows 是 .exe
```

也可以在 GitHub 上构建，各个系统的一次都做好，见[发版](release.md)。设计和测法见 [`desktop.md`](desktop.md)。

- **Mac** 最低 13。**Windows** 10 和 11，只在发版时自动装上、打开过。页面用系统自带的网页视图显示，Mac 上是 WebKit，Windows 上是 WebView2。
- 没有用开发者账号签名。自己构建的可以直接打开；从别处下载的，Mac 要在「系统设置 → 隐私与安全性」里允许，Windows 会提醒一次。
- 笔记存在这台电脑上，和浏览器里的不是同一份，开发时（`npm run desktop`）看到的也是另一份。覆盖安装不会丢。

## 网页版

```sh
npm run build      # 结果在 dist/，全是静态文件
npx vite preview   # 在自己电脑上看构建的结果
```

把 `dist/` 整个目录放到任何能提供静态文件的服务器上就行，不需要[同步的服务器](server.md)。两个都用时放在同一个域名最省事，配法见 [`server.md`](server.md#网页版放在同一个域名)。

- **要用 `https://`。** `localhost` 例外。用 `http://` 时没有版本历史，不能分享文字，也不能安装成应用。
- 要放在域名的根目录，放在子目录里打不开：图标、小鱼和 `manifest.webmanifest` 用的都是从根开始的地址。
- 页面之间切换不改变网址，所以不用配置重写规则。
- `assets/` 里的文件名带哈希，可以长期缓存；`index.html` 不要缓存，否则更新了也看不到。
- 笔记存在每个人自己的浏览器里，服务器上没有。**定下网址之后不要换**：换了域名、端口或协议，浏览器就当成另一个网站，原来的笔记看不到。

笔记什么时候会被浏览器清掉，见 [`features.md`](features.md#网页版)。
