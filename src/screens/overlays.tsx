import { useState } from "react";
import { closeOverlay, showOverlay } from "../app/router";
import { addNotebook, deleteNotebook, moveNote, updateNotebook } from "../data/library";
import { NOTEBOOK_COLORS, type Note, type Notebook, type NotebookColor } from "../data/types";
import { Dialog, Sheet } from "../ui/Overlay";
import { toast } from "../ui/Toast";

const COLOR_NAMES: Record<NotebookColor, string> = {
	orange: "橙色",
	yellow: "黄色",
	green: "绿色",
	teal: "青色",
	blue: "蓝色",
	purple: "紫色",
	pink: "粉色",
	gray: "灰色",
};

function NotebookDialog({ notebook, taken }: { notebook?: Notebook; taken: string[] }) {
	const [name, setName] = useState(notebook?.name ?? "");
	const [color, setColor] = useState<NotebookColor>(notebook?.color ?? NOTEBOOK_COLORS[taken.length % 8]);
	const clean = name.trim();
	const exists = taken.includes(clean) && clean !== notebook?.name;
	return (
		<Dialog
			title={notebook ? "编辑本子" : "新建本子"}
			action={notebook ? "完成" : "新建"}
			disabled={!clean || exists}
			onAction={() => (notebook ? updateNotebook(notebook.id, { name: clean, color }) : addNotebook(clean, color))}
		>
			<input
				data-focus=""
				value={name}
				maxLength={30}
				placeholder="本子名称"
				aria-label="本子名称"
				enterKeyHint="done"
				onChange={(e) => setName(e.target.value)}
			/>
			{exists ? <p className="dialog-problem">已经有同名的本子</p> : null}
			<div className="swatches" role="radiogroup" aria-label="颜色">
				{NOTEBOOK_COLORS.map((each) => (
					<button
						key={each}
						type="button"
						role="radio"
						aria-checked={each === color}
						aria-label={COLOR_NAMES[each]}
						data-color={each}
						onClick={() => setColor(each)}
					/>
				))}
			</div>
		</Dialog>
	);
}

export function editNotebook(notebooks: Notebook[], notebook?: Notebook) {
	showOverlay(<NotebookDialog notebook={notebook} taken={notebooks.map((each) => each.name)} />);
}

export function askDeleteNotebook(notebooks: Notebook[], notebook: Notebook, count: number, then?: () => void) {
	if (notebooks.length < 2) {
		closeOverlay(() => toast("至少要留一个本子"));
		return;
	}
	showOverlay(
		<Dialog
			title={`删除“${notebook.name}”？`}
			text={count ? `里面的 ${count} 篇笔记也会一起删除，无法恢复。` : "这个本子是空的。"}
			action="删除"
			danger
			onAction={() => {
				then?.();
				deleteNotebook(notebook.id);
			}}
		/>,
	);
}

export function pickNotebook(title: string, notebooks: Notebook[], current: string | undefined, run: (id: string) => void) {
	showOverlay(
		<Sheet
			title={title}
			choices={notebooks.map((each) => ({
				label: each.name,
				color: each.color,
				on: each.id === current,
				run: () => run(each.id),
			}))}
		/>,
	);
}

export function askMoveNote(note: Note, notebooks: Notebook[], then?: () => void) {
	pickNotebook("移到本子", notebooks, note.notebookId, (id) => {
		if (id === note.notebookId) return;
		moveNote(note.id, id);
		toast(`已移到“${notebooks.find((each) => each.id === id)?.name}”`);
		then?.();
	});
}
