import { Sheet } from "@yumg/float-glass/react";
import { listShortcuts } from "@yumg/yueditor/react";
import { showOverlay } from "../app/router";
import { SHORTCUT_OPTIONS } from "../editor/options";
import { ALT, MOD } from "../platform/keys";

const APP = {
	id: "app",
	title: "鱼忘",
	items: [
		{ keys: `${MOD} ${ALT} N`, label: "写新笔记" },
		{ keys: `${MOD} ⇧ F`, label: "搜索所有笔记" },
		{ keys: `${MOD} \\`, label: "打开、收起旁边的笔记；窗口窄时是目录和笔记" },
		{ keys: `${MOD} ⇧ L`, label: "切换深色和浅色" },
		{ keys: `${MOD} ,`, label: "设置" },
	],
};
/** The board's own keys; it has no list of them to ask for. */
const BOARD = {
	id: "board",
	title: "画板",
	items: [
		{ keys: "V", label: "选择" },
		{ keys: "P / M / B", label: "钢笔、荧光笔、铅笔" },
		{ keys: "E", label: "橡皮" },
		{ keys: "L", label: "套索" },
		{ keys: "T / N", label: "加文字、加便笺" },
		{ keys: "↵", label: "改选中的文字" },
		{ keys: `${MOD} ↵ / Esc`, label: "写完文字" },
		{ keys: "← ↑ ↓ →", label: "移动选中的，按住 ⇧ 走得更远" },
		{ keys: `⇧ 点击`, label: "多选" },
		{ keys: `${MOD} A`, label: "全选" },
		{ keys: `${MOD} C / X / V`, label: "拷贝、剪切、粘贴" },
		{ keys: `${MOD} D`, label: "再来一份" },
		{ keys: "⌫", label: "删除" },
		{ keys: `${MOD} ] / [`, label: "上移、下移一层" },
		{ keys: `${MOD} ⇧ ] / [`, label: "移到最前、最后" },
		{ keys: "空格 拖动", label: "移动画板" },
		{ keys: `${MOD} + / −`, label: "放大、缩小" },
		{ keys: `${MOD} 0`, label: "原来的大小" },
		{ keys: "⇧ 1", label: "看到全部" },
		{ keys: "Esc", label: "取消选择，再按一次结束绘图" },
	],
};
const VIEWS = [
	["1", "编辑"],
	["2", "对照"],
	["3", "源码"],
	["4", "预览"],
] as const;

function Shortcuts() {
	const groups = listShortcuts(SHORTCUT_OPTIONS);
	return (
		<Sheet title="快捷键">
			<div className="shortcuts">
				{[
					APP,
					{ id: "views", title: "视图", items: VIEWS.map(([key, label]) => ({ keys: `${MOD} ⇧ ${key}`, label })) },
					...groups,
					BOARD,
				].map(({ id, title, items }) => (
					<section key={id}>
						<h3>{title}</h3>
						{items.map(({ keys, label }) => (
							<div key={keys + label}>
								<span>{label}</span>
								<kbd className="ui-key">{keys}</kbd>
							</div>
						))}
					</section>
				))}
			</div>
		</Sheet>
	);
}

export const showShortcuts = () => showOverlay(<Shortcuts />, { modal: true });
