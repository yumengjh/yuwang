<p align="center"><img src="public/icon.svg" width="96" alt=""></p>
<h1 align="center">鱼忘</h1>
<p align="center"><b>AI 改笔记像审代码：每处改动用红绿标出，你接受才算数。</b><br>没有账号，笔记只存在你自己的设备上。iPhone、安卓、电脑和浏览器都能用。</p>

<p align="center"><b><a href="https://bw.yumg.cn/">打开网页版</a></b> · <b><a href="https://github.com/yumengjh/yuwang/releases/latest">下载安装包</a></b></p>

<p align="center"><img src="docs/images/ai.png" width="95%" alt="一篇上线计划，AI 的改动标在原处：改了日期和表格里的一格，加了一条待办，右边写着每一处的理由，下面是拒绝和接受"></p>
<p align="center">
<img src="docs/images/home.png" width="23%" alt="首页：全部笔记、待办、下一节课，下面是几个本子">
<img src="docs/images/note.png" width="23%" alt="一篇笔记：文字上用笔画了圈，有图片、待办和两张贴纸">
<img src="docs/images/todo.png" width="23%" alt="待办：所有笔记里的待办列在一页，有日期和星标">
<img src="docs/images/class.png" width="23%" alt="课程表：一周的课，今天的一列亮着，红线是现在的时间">
</p>
<p align="center"><img src="docs/images/desktop.png" width="95%" alt="电脑上的同一篇笔记：上面一排工具，右边是目录"></p>

都说鱼的记忆只有七秒，所以要写下来。名字是“遗忘”的谐音。

- **AI 改了什么，看得清清楚楚。** 文字标到字，表格标到格，写着为什么改；要一起改的绑在一起决定。没接受之前，笔记一个字都不变。用你自己的模型密钥，也可以整个关掉。
- **Claude、ChatGPT 也能来改。** 每个工具能看哪些本子、能不能直接改、用到什么时候，都由你定；默认每一处先问你。这一项要有自己的服务器。
- **打开就能写。** 像 iPhone 的备忘录：几个本子、一堆笔记，键盘上方有一排工具，边写边存。
- **不只是文字。** 待办、表格、图片、手写、画板、公式、流程图、课程表，还能把照片抠成贴纸，贴在字上。
- **不收集任何东西。** 想让几台设备的笔记一样，可以用自己的服务器同步，默认关闭；内容在设备上加密后才上传。
- **开源，MIT 许可证。** 一份 React + TypeScript 的界面，用 [Capacitor](https://capacitorjs.com) 装进手机，用 [Tauri](https://tauri.app) 装进电脑；编辑器是同一个作者的 [Folio](https://github.com/yumengjh/editor-start)。

> **现在的状态**：个人项目，还在开发，没有上架应用商店。笔记只在设备上，**删除 app 会一起删掉**，请不时到“设置 → 数据”导出一份。

[先试一试](#先试一试) · [功能](#功能) · [安装](#安装) · [同步](#同步可选) · [还没有的](#还没有的) · [文档](#文档)

## 先试一试

- **不用安装**：打开[网页版](https://bw.yumg.cn/)，手机和电脑都行。笔记存在你的浏览器里，不会传到服务器。iPhone 上请先加到主屏幕再写，不然 Safari 会清掉 7 天没有打开过的网站的数据。
- **装到设备上**：到 [Releases](https://github.com/yumengjh/yuwang/releases/latest) 下载，见[下面的表](#安装)。

## 功能

| | |
| --- | --- |
| 整理 | 本子、置顶、排序、按日期分组、列表和画廊；搜索所有笔记，包括画板和便笺上的字；删掉的保留 30 天 |
| 写 | 标题、列表、表格、图片、附件、代码、数学公式、Mermaid 图表；目录、专注模式；离开后再打开，还在上次读到的地方 |
| 画 | 直接在文字上手写、贴便笺、画形状；或插入一块无限大的画板 |
| 贴纸 | 把图片和 GIF 做成自己的贴纸，可以裁剪和抠图，随意摆在文字上。iPhone 上能自动抠出主体，在手机上完成，不联网 |
| 待办 | 日期、重要、分步骤；一页里看所有笔记的待办；到时间提醒（iPhone 和安卓） |
| 课程表 | 单双周、大节，首页就能看到下一节课在哪 |
| AI 助手 | 说说、改改这一篇，或在字上做标记一起交给它；改动一处一处接受 |
| 找回 | 版本历史可以对比、恢复；修改记录里看得到每一处是谁改的、为什么；可以设成只读 |
| 小组件 | iPhone 的主屏幕和锁定屏幕，点一下直接开始写 |
| 带走 | 导出 Markdown、HTML 和全部数据，导入 Markdown、HTML 和文本 |
| 外观 | 深浅色、毛玻璃和液态玻璃、五种字体、点阵和方格背景，每篇可以不一样 |

打开同步以后，还可以：

- **在别的电脑上写**：手机出一个配对码，在公共电脑的浏览器里输入，只写这一篇；到期自动断开，那台电脑上不留内容。
- **让 Claude、ChatGPT 这类 AI 工具读写笔记**（MCP）：每个工具能看哪些本子、能不能直接改、用到什么时候，都由你定。
- **把一篇笔记公开成网页。**

每个功能在哪里点、有什么限制，见[功能清单](docs/features.md)。

## 安装

| 系统 | 下载 | 第一次打开 |
| --- | --- | --- |
| 安卓 7.0 以上 | `.apk` | 允许“安装未知应用” |
| Mac，macOS 13 以上 | `.dmg`，Intel 和 Apple 芯片都能用 | 没有公证，被拦下时到“系统设置 → 隐私与安全性”点“仍要打开” |
| Windows 10、11 | `.exe` | 没有签名，提示时点“更多信息 → 仍要运行”。这个系统试得还少 |
| iPhone，iOS 17 以上 | `.ipa`，没有签名 | 要用 SideStore、AltStore 这类工具，以自己的 Apple 账号签名；免费账号每 7 天要续一次 |

安装包都在 [Releases](https://github.com/yumengjh/yuwang/releases/latest)。每台设备、每个浏览器里的笔记各是一份，想让它们一样，用[同步](#同步可选)。

自己构建需要 Node.js 22 以上：

```sh
git clone https://github.com/yumengjh/yuwang.git
cd yuwang
npm install
npm run dev        # 在浏览器里打开 http://localhost:8900
```

装到手机、打包电脑版、把网页放到自己的网站上，见[安装和构建](docs/install.md)。

## 同步（可选）

不用服务器，写笔记的功能一样不少。想让几台设备的笔记一样，可以自己运行一个小服务器：用 Rust 写的，一个程序加一个 SQLite 文件，空闲时占不到 4 MB 内存（在 Mac 上测的）。

笔记在设备上加密后才上传，没有密码，管服务器的人也打不开。有两种例外，都要你主动打开：公开成网页的那几篇不加密；AI 工具在用的时候，服务器会在内存里临时打开笔记，能控制服务器的人有办法看到。**忘了密码，服务器上的那份谁也找不回来**，设备上的不受影响。

怎么装、配 HTTPS 和备份，见[服务器](docs/server.md)。

## 还没有的

- 和别人一起写同一篇。同步只在自己的设备之间。
- 锁定笔记、标签、录音、扫描文稿。
- 电脑版和网页版的提醒；安卓的小组件和自动抠图。
- 网页版的离线打开。

更多见[和备忘录相比还没有的](docs/features.md#和备忘录相比还没有的)。

## 文档

- [功能清单](docs/features.md)：每个功能在哪里点、有什么限制
- [安装和构建](docs/install.md)：自己构建手机、电脑和网页版；[发版](docs/release.md)
- [服务器](docs/server.md)：同步、AI 工具和公开的网页
- [参与开发](docs/development.md)：代码怎么分、笔记怎么存、编辑器怎么更新
- [界面规范](docs/float-glass-ui.md)和[它在这里的用法](docs/ui.md)

遇到问题或有想法，欢迎提 [issue](https://github.com/yumengjh/yuwang/issues)。

## 许可证

[MIT](LICENSE)。用到的字体另有许可证，都是 SIL Open Font License 1.1：

- 安卓样式的表情：[Noto Color Emoji](https://github.com/googlefonts/noto-emoji)
- 正文的宋体、仿宋、楷体：[思源宋体](https://github.com/adobe-fonts/source-han-serif)、[朱雀仿宋](https://github.com/TrionesType/zhuque)、[霞鹜文楷](https://github.com/lxgw/LxgwWenKai)

许可证的原文在 `vendor/` 里对应的安装包中。本项目和 Apple 没有关系，“备忘录”只用来说明它像什么。
