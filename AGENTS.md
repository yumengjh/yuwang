# 给改这个项目的人和 AI

- 改界面之前先读 `docs/float-glass-ui.md`（规范，第一部分必须遵守）和 `docs/ui.md`（在这个 app 里的用法）。交付前过一遍规范第 13 节的清单。
- 颜色只用 `@yumg/float-glass` 的变量（`--ui-…`，在它的 `tokens.css`），组件里不写死颜色。
- 系统之间的差别只写在 `src/platform`；编辑器的用法只写在 `src/editor`。
- 修问题先看出在哪一层：换一个网页用编辑器也会遇到的（工具栏时机、面板、光标、图标），改编辑器仓库的源码并加测试，再用 `scripts/update-editor.sh` 更新到这里，不在这里打补丁；通用的外观和控件，改那边的 `packages/float-glass`；只和这个 app 有关的（页面切换、自己的页面、iOS / Android 原生）改这里。
- 每做完一个功能，同一轮更新 `docs/features.md`（入口、限制、还没有的）、`docs/ui.md`；改了构建和安装，更新 `docs/install.md`（发版流程是 `docs/release.md`）；改了代码结构和存储，更新 `docs/development.md`。`README.md` 给第一次来的人看，保持简短，只写大的功能和现状。
