import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Anchor, Confirm, Icon, Menu, Popover, type RowAction, toast } from "@yumg/float-glass/react";
import { closeOverlay, showOverlay } from "../app/router";
import { addNotebook, deleteNotebook, deleteNotes, eraseNotes, moveNotes, pinNotes, updateNotebook } from "../data/library";
import { DELETED_DAYS } from "../data/dates";
import { emojiOf, NOTEBOOK_EMOJIS } from "../data/emoji";
import type { Note, Notebook } from "../data/types";

function NotebookPanel({ anchor, notebook, taken }: { anchor: Anchor; notebook?: Notebook; taken: string[] }) {
	const [name, setName] = useState(notebook?.name ?? "");
	const [emoji, setEmoji] = useState(notebook ? emojiOf(notebook) : NOTEBOOK_EMOJIS[0]);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => input.current?.focus(), []);
	const clean = name.trim();
	const exists = clean !== notebook?.name && taken.includes(clean);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (!clean || exists) return;
		closeOverlay(() => (notebook ? updateNotebook(notebook.id, { name: clean, emoji }) : addNotebook(clean, emoji)));
	};
	const pick = (next: string) => {
		setEmoji(next);
		// Seen at once on the notebook itself.
		if (notebook) updateNotebook(notebook.id, { name: notebook.name, emoji: next });
	};
	return (
		<Popover anchor={anchor} label={notebook ? "编辑本子" : "新建本子"}>
			<form className="ui-panel" onSubmit={submit}>
				<div className="ui-panel-row">
					<span className="ui-emoji" aria-hidden="true">
						{emoji}
					</span>
					<input
						ref={input}
						value={name}
						maxLength={30}
						placeholder="本子名称"
						aria-label="本子名称"
						enterKeyHint="done"
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="ui-btn" aria-label="完成" title="完成" disabled={!clean || exists}>
						<Icon name="check" />
					</button>
				</div>
				{exists ? <p className="ui-danger">已经有同名的本子，换一个名称</p> : null}
				<div className="ui-emojis" role="group" aria-label="图标">
					{NOTEBOOK_EMOJIS.map((each) => (
						<button key={each} type="button" aria-pressed={each === emoji} aria-label={each} onClick={() => pick(each)}>
							{each}
						</button>
					))}
				</div>
			</form>
		</Popover>
	);
}

export function editNotebook(anchor: Anchor, notebooks: Notebook[], notebook?: Notebook) {
	showOverlay(<NotebookPanel anchor={anchor} notebook={notebook} taken={notebooks.map((each) => each.name)} />);
}

export function askDeleteNotebook(notebook: Notebook, count: number, then?: () => void) {
	showOverlay(
		<Confirm
			title={`删除“${notebook.name}”？`}
			text={count ? `里面的 ${count} 篇笔记会移到“最近删除”，保留 ${DELETED_DAYS} 天。` : "这个本子是空的。"}
			action="删除"
			onAction={() => {
				then?.();
				void deleteNotebook(notebook.id);
			}}
		/>,
		{ modal: true },
	);
}

export function pickNotebook(
	anchor: Anchor,
	label: string,
	notebooks: Notebook[],
	current: string | undefined,
	run: (id: string) => void,
) {
	showOverlay(
		<Menu
			anchor={anchor}
			label={label}
			groups={[
				notebooks.map((each) => ({
					label: each.name,
					emoji: emojiOf(each),
					checked: each.id === current,
					run: () => run(each.id),
				})),
			]}
		/>,
	);
}

/** `current`: the notebook all of them are in now, if it is one. */
export function askMoveNotes(anchor: Anchor, ids: string[], current: string | undefined, notebooks: Notebook[], then?: () => void) {
	pickNotebook(anchor, "移到本子", notebooks, current, (id) => {
		then?.();
		if (id === current) return;
		moveNotes(ids, id);
		toast(`已移到“${notebooks.find((each) => each.id === id)?.name}”`);
	});
}

/** The only deleting that cannot be taken back. */
export function askErase(ids: string[], then?: () => void) {
	showOverlay(
		<Confirm
			title={ids.length > 1 ? `永久删除 ${ids.length} 篇笔记？` : "永久删除这篇笔记？"}
			text="删除后无法恢复。"
			action="永久删除"
			onAction={() => {
				then?.();
				void eraseNotes(ids);
			}}
		/>,
		{ modal: true },
	);
}

function Question({ text, answer }: { text: string; answer(yes: boolean): void }) {
	// Gone in any other way is a no.
	useEffect(() => () => answer(false), [answer]);
	const end = text.indexOf("？") + 1;
	return (
		<Confirm title={text.slice(0, end) || text} text={end ? text.slice(end) : ""} action="确定" onAction={() => answer(true)} />
	);
}
/** The editor's own questions, such as before a version is restored. */
export const ask = (text: string) =>
	new Promise<boolean>((answer) => showOverlay(<Question text={text} answer={answer} />, { modal: true }));

/** What a note in a list offers. */
export const noteActions = (note: Note, notebooks: Notebook[]): RowAction[] => [
	{
		icon: "move",
		label: "移到其他本子…",
		short: "移动",
		opens: true,
		run: (anchor) => askMoveNotes(anchor, [note.id], note.notebookId, notebooks),
	},
	{ icon: "trash", label: "删除", short: "删除", danger: true, run: () => void deleteNotes([note.id]) },
];

export const pinAction = (note: Note): RowAction => ({
	icon: note.pinned ? "unpin" : "pin",
	label: note.pinned ? "取消置顶" : "置顶",
	short: note.pinned ? "取消" : "置顶",
	run: () => pinNotes([note.id], !note.pinned),
});
