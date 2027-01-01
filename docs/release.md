# 发版

一次做好安卓、Mac、Windows 和 iPhone 的安装包，放到 [Releases](https://github.com/yumengjh/yuwang/releases)。全部在 GitHub 上构建，不占自己的电脑。只能手动触发，推代码不会发版。

## 怎么发

1. 改 `package.json` 里的 `version`，推到 `main`。四个系统的版本号都从这里来，不用改别处。
2. 仓库的 Actions → 发版 → Run workflow。
   - **发布**不勾：只构建，安装包在这次运行的页面下面，用来先试。
   - **发布**勾上：四个都构建成功以后，打上 `v<版本>` 的 tag，建好 Release，放上安装包。有一个失败就什么也不发。
   - **这一版改了什么**：写在发布说明最前面。后面“下载哪一个”的表在 `.github/release-notes.md`。

也可以用命令：`gh workflow run release.yml -f publish=true -f notes="……"`。

同一个版本号不能发两次，流程一开始就会停下。网页版不在这个流程里，用 [`scripts/deploy.sh`](server.md#用脚本更新)。

## 各个安装包

| 系统 | 签名 | 说明 |
| --- | --- | --- |
| 安卓 | 自己的钥匙 | 正式版（release），不是 `scripts/android-build.sh` 出的测试版。两种签名不同，**不能互相覆盖安装**，要先卸载，笔记会一起删掉，先导出 |
| Mac | 只有本地签名，没有公证 | Intel 和 Apple 芯片用同一个 |
| Windows | 没有 | 64 位 |
| iPhone | 没有 | 给 SideStore、AltStore 这类工具用，各人用自己的账号签名 |

Mac 和 Windows 的构建完以后会装上、打开，过 20 多秒看它还在不在运行，并截一张图，在运行页面下面的 `opened-mac`、`opened-windows`。只能看出能不能打开，别的仍要自己试。

文件名用 `yuwang-`，不用“鱼忘”：GitHub 会去掉 Release 文件名里的中文。

## 安卓的签名钥匙

手机只允许同一把钥匙签的新版本覆盖旧版本。**这把钥匙丢了，以后的版本就不能覆盖安装，所有人都要卸载重装。**

- 存在仓库的 Secrets 里：`ANDROID_KEYSTORE`（`.p12` 文件的 base64）和 `ANDROID_KEYSTORE_PASSWORD`。Secrets 存进去就读不出来，所以原件要另外备份，不放进仓库。
- 在自己电脑上构建正式版：设好 `YUWANG_KEYSTORE`（文件的位置）和 `YUWANG_KEYSTORE_PASSWORD`，在 `android/` 里运行 `./gradlew assembleRelease`。没有设的话，做出来的 APK 没有签名，装不上。
