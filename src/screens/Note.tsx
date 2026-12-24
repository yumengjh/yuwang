import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Anchor, BottomBar, from, IconButton, Islands, Menu, type MenuItem, TextButton, toast } from "@yumg/float-glass/react";
import { useColumns } from "../app/columnCount";
import { goBack, isOpen, push, showOverlay, useMode, usePage } from "../app/router";
import { followEdge } from "../app/Stack";
import { daysLeft, longDate } from "../data/dates";
import {
	deleteNotes,
	eraseNotes,
	findAny,
	hideDone,
	isReadOnly,
	keepCopy,
	pinNotes,
	readDocument,
	saveNote,
	setReadOnly,
	useLibrary,
	writtenElsewhere,
} from "../data/library";
import { changeSettings, useSettings } from "../data/settings";
import type { NoteDocument } from "../data/types";
import { emptyDocument, summarize, toPlainText } from "../editor/document";
import { type EditorHandle, NoteEditor } from "../editor/NoteEditor";
import { type OpenDocument, type OpenNote, openNotes, useRunningSync } from "../editor/sync";
import { platform } from "../platform";
import { restore } from "./Deleted";
import { createOutline, hasOutline, OutlineIsland, showOutline, useHasOutline, useOutlineRoom } from "./Outline";
import { ask, askErase, askMoveNotes } from "./overlays";

/** Sharing ends in the system's sheet; not getting there is said. */
const share = (sharing: Promise<void>) =>
	sharing.catch((error) => {
		console.error(error);
		toast("没有分享成功，请再试一次");
	});

/** The tools for a mouse are in the row of the page's own buttons, between them. */
function useToolsRoom() {
	const page = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		for (const side of ["left", "right"]) {
			const buttons = page.current?.querySelector<HTMLElement>(`:scope > .ui-layer > .ui-top-${side}`);
			page.current?.style.setProperty(`--ui-tools-${side}`, `${buttons ? buttons.offsetWidth + 20 : 12}px`);
		}
	});
	return page;
}

/** The page of the versions that going back takes away; the editor marks it. */
function versionsPage(note: HTMLElement) {
	const top = note.querySelector<HTMLElement>(".fo-versions [data-leaves]");
	return top && { top, under: top.previousElementSibling as HTMLElement | null };
}

interface Props {
	noteId: string;
	notebookId: string;
	fresh?: boolean;
	/** The block it was opened for. */
	at?: string;
}

export function NoteScreen({ noteId, notebookId, fresh, at }: Props) {
	const { notebooks, notes, deleted } = useLibrary();
	const { readOnly: byDefault, listsHidden, outlineHidden } = useSettings();
	const { leave, onBack } = usePage();
	const page = useToolsRoom();
	const note = notes.find((each) => each.id === noteId) ?? deleted.find((each) => each.id === noteId);
	const [document, setDocument] = useState<NoteDocument | "failed" | null>(() => (fresh && !note ? emptyDocument() : null));
	const removed = useRef(false);
	// In "recently deleted": to read, until it is restored. Not when it is
	// deleted here, as the page is leaving then.
	const trashed = Boolean(note?.deletedAt) && !removed.current;
	// It was there and is no more: erased from the list beside it, or in another
	// tab, or the browser went back to it.
	const known = useRef(!fresh);
	if (note) known.current = true;
	const gone = known.current && !note && !removed.current;
	const locked = note ? isReadOnly(note, byDefault) : byDefault && Boolean(fresh);
	// Writing in a note that opens to read, until it is left.
	const [writing, setWriting] = useState(Boolean(fresh && !note));
	/** Closes the versions, while they cover the note. */
	const [history, setHistory] = useState<(() => void) | null>(null);
	const versions = history !== null;
	useMode(versions, () => history?.());
	useEffect(() => {
		if (versions && platform.edgeSwipeBack && page.current) return followEdge(page.current, goBack, versionsPage);
	}, [versions, page]);
	// Setting up the editor takes a moment, in which the page could not start to
	// move: let it start first.
	const [moving, setMoving] = useState(false);
	useEffect(() => {
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setMoving(true));
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	const editor = useRef<EditorHandle>(null);
	const columns = useColumns();
	const [outline] = useState(createOutline);
	const outlined = useHasOutline(outline);
	const outlineRoom = useOutlineRoom(page) && columns > 1;
	const outlineShown = outlined && outlineRoom && !outlineHidden;
	const goTo = (id: string) => editor.current?.goTo(id);
	const empty = useRef(false);

	const elsewhere = writtenElsewhere.use();
	const seen = useRef(elsewhere);
	useEffect(() => {
		if (elsewhere === seen.current) return;
		seen.current = elsewhere;
		// Read again, and set up anew with what is there now.
		if (elsewhere?.noteId === noteId) setDocument(null);
	}, [elsewhere, noteId]);

	// Before the text is read: from then on this page gets what other devices
	// write, and nothing is written behind its back.
	const sync = useRunningSync();
	const [link, setLink] = useState<OpenDocument | null>(null);
	useEffect(() => {
		if (!sync) return;
		const opened = sync.open(noteId);
		setLink(opened);
		return () => {
			opened.close();
			setLink(null);
		};
	}, [sync, noteId]);
	useEffect(() => {
		const open: OpenNote = {
			save: async () => (await editor.current?.flush()) ?? true,
			editor: () => editor.current?.api() ?? null,
		};
		openNotes.set(noteId, open);
		return () => {
			if (openNotes.get(noteId) === open) openNotes.delete(noteId);
		};
	}, [noteId]);

	useEffect(() => {
		if (document) return;
		let here = true;
		readDocument(noteId).then(
			(found) => here && setDocument(found?.length ? found : emptyDocument()),
			() => here && setDocument("failed"),
		);
		return () => {
			here = false;
		};
	}, [noteId, document]);

	const save = async (next: NoteDocument, here: boolean) => {
		// Erased meanwhile, saving would bring it back.
		if (removed.current || (known.current && !findAny(noteId))) return false;
		const summary = summarize(next);
		if (summary || here) empty.current = !summary;
		// Nothing written yet: there is no note to keep.
		if (!summary && !findAny(noteId)) return true;
		return saveNote(noteId, notebookId, next, summary, here);
	};
	// A note emptied by hand goes when it is left. After the editor's last save;
	// not when the window only got another number of columns.
	useEffect(
		() => () => {
			window.setTimeout(() => {
				if (empty.current && !removed.current && !isOpen(noteId)) void eraseNotes([noteId]);
			});
		},
		[noteId],
	);
	/** The page goes too; what was just written is kept first. */
	const leaveWith = (run: () => void) => {
		editor.current?.flush();
		removed.current = true;
		leave();
		run();
	};

	const original = notes.find((each) => each.id === note?.conflictOf) ?? deleted.find((each) => each.id === note?.conflictOf);
	const copyMenu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="冲突副本"
				groups={[
					[
						{
							label: "打开原来那篇",
							icon: "stack",
							disabled: !original,
							run: () => original && push({ screen: "note", noteId: original.id, notebookId: original.notebookId }),
						},
						{ label: "不再标为副本", icon: "close", run: () => keepCopy(noteId) },
					],
				]}
				foot={
					<span>
						{original
							? "两台设备都改了那一篇，这里是另存下来的一份。对照之后，删掉不要的。"
							: "两台设备都改了同一篇，这里是另存下来的一份。原来那篇已经删除。"}
					</span>
				}
			/>,
		);

	const readOnly = trashed || (locked && !writing);
	const menu = (anchor: Anchor) => {
		if (!note) return;
		const written = () => editor.current?.document() ?? [];
		const groups: MenuItem[][] = trashed
			? [
					[
						{
							label: "永久删除…",
							icon: "trash",
							danger: true,
							opens: true,
							run: () => askErase([noteId], () => leaveWith(() => {})),
						},
					],
				]
			: [
					[
						{
							label: note.pinned ? "取消置顶" : "置顶",
							icon: note.pinned ? "unpin" : "pin",
							run: () => pinNotes([noteId], !note.pinned),
						},
						{ label: "在笔记中查找", icon: "search", run: () => editor.current?.find() },
						...(columns === 1 && hasOutline(outline)
							? [{ label: "目录", icon: "outline" as const, opens: true, run: () => showOutline(anchor, outline, goTo) }]
							: []),
						{ label: "全选", icon: "selectAll", disabled: readOnly, run: () => editor.current?.selectAll() },
						{
							label: "移到其他本子…",
							icon: "move",
							opens: true,
							run: () => askMoveNotes(anchor, [noteId], note.notebookId, notebooks),
						},
					],
					[
						{
							label: "只读",
							icon: "read",
							checked: locked,
							run: () => {
								editor.current?.flush();
								setWriting(false);
								setReadOnly(noteId, !locked);
							},
						},
						...(note.tasks?.length
							? [
									{
										label: "收起已完成的待办",
										icon: "list" as const,
										checked: Boolean(note.hideDone),
										run: () => hideDone(noteId, !note.hideDone),
									},
								]
							: []),
						{ label: "版本历史", icon: "history", run: () => editor.current?.history() },
					],
					[
						{ label: "分享文字", icon: "share", run: () => void share(platform.shareText(toPlainText(written()))) },
						{
							label: "导出 Markdown",
							icon: "file",
							run: () => {
								const name = note.title.replace(/[\\/:*?"<>|\s]+/g, " ").trim().slice(0, 60) || "笔记";
								const file = new File([editor.current?.markdown() ?? ""], `${name}.md`, { type: "text/markdown" });
								void share(platform.shareFile(file));
							},
						},
					],
					[
						{
							label: "删除笔记",
							icon: "trash",
							danger: true,
							run: () => leaveWith(() => void deleteNotes([noteId])),
						},
					],
				];
		showOverlay(
			<Menu
				anchor={anchor}
				label="更多"
				groups={groups}
				foot={
					<>
						<span>{notebooks.find((each) => each.id === note.notebookId)?.name}</span>
						<span>修改于 {longDate(note.updatedAt)}</span>
						<span>创建于 {longDate(note.createdAt)}</span>
					</>
				}
			/>,
		);
	};

	return (
		<div className="ui-screen" ref={page} data-outline={outlineShown || undefined}>
			{gone ? (
				<div className="empty whole">
					<p>这篇笔记已经删除</p>
				</div>
			) : document === "failed" ? (
				<div className="empty whole">
					<p>这篇笔记没有读出来，返回后再打开试试</p>
				</div>
			) : document && moving ? (
				<NoteEditor
					ref={editor}
					noteId={noteId}
					document={document}
					writtenAt={note?.updatedAt}
					autoFocus={fresh && !note}
					at={at}
					hideDone={note?.hideDone}
					readOnly={readOnly}
					onSave={save}
					onOutline={outline.set}
					sync={link?.sync}
					onHistory={(close) => setHistory(() => close)}
					confirm={ask}
				/>
			) : null}
			{history ? null : (
				<Islands
					onBack={onBack}
					left={
						columns > 1 && !onBack ? (
							<IconButton
								icon="sidebar"
								label={listsHidden ? "显示列表" : "收起列表"}
								onClick={() => changeSettings({ listsHidden: !listsHidden })}
							/>
						) : undefined
					}
				>
					{note?.conflictOf && !trashed ? (
						<TextButton label="冲突副本" onClick={(button) => copyMenu(from(button))} />
					) : null}
					{locked && !trashed && !gone ? (
						<IconButton
							icon={writing ? "check" : "edit"}
							label={writing ? "完成" : "修改"}
							onClick={() => {
								editor.current?.flush();
								setWriting(!writing);
							}}
						/>
					) : null}
					{outlined && columns > 1 && !gone ? (
						<IconButton
							icon="outline"
							label={!outlineRoom ? "目录" : outlineShown ? "收起目录" : "显示目录"}
							onClick={(button) =>
								outlineRoom
									? changeSettings({ outlineHidden: !outlineHidden })
									: showOutline(from(button), outline, goTo)
							}
						/>
					) : null}
					<IconButton icon="more" label="更多" disabled={!note} onClick={(button) => menu(from(button))} />
				</Islands>
			)}
			{outlineShown && !history && !gone ? <OutlineIsland outline={outline} onGo={goTo} /> : null}
			{trashed && note?.deletedAt && !history ? (
				<BottomBar>
					<div className="ui-glass ui-bar">
						<span>还剩 {Math.max(1, daysLeft(note.deletedAt))} 天</span>
						<TextButton
							icon="restore"
							label="恢复"
							onClick={() => restore([noteId])}
						/>
					</div>
				</BottomBar>
			) : null}
		</div>
	);
}
