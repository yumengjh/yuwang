import { useEffect, useRef, useState } from "react";
import { back, showOverlay } from "../app/router";
import { daysLeft, longDate } from "../data/dates";
import { deleteNotes, eraseNotes, findNote, pinNotes, readDocument, saveNote, useLibrary } from "../data/library";
import type { NoteDocument } from "../data/types";
import { emptyDocument, summarize, toPlainText } from "../editor/document";
import { type EditorHandle, NoteEditor } from "../editor/NoteEditor";
import { platform } from "../platform";
import { type Anchor, from, Menu, type MenuItem } from "../ui/Overlay";
import { BottomBar, IconButton, Islands, TextButton } from "../ui/Screen";
import { toast } from "../ui/Toast";
import { restore } from "./Deleted";
import { askErase, askMoveNotes } from "./overlays";

/** Sharing ends in the system's sheet; not getting there is said. */
const share = (sharing: Promise<void>) =>
	sharing.catch((error) => {
		console.error(error);
		toast("没有分享成功，请再试一次");
	});

export function NoteScreen({ noteId, notebookId, fresh }: { noteId: string; notebookId: string; fresh?: boolean }) {
	const { notebooks, notes, deleted } = useLibrary();
	const note = notes.find((each) => each.id === noteId) ?? deleted.find((each) => each.id === noteId);
	const [document, setDocument] = useState<NoteDocument | "failed" | null>(() => (fresh && !note ? emptyDocument() : null));
	// Opened out of "recently deleted": to read, until it is restored. Not when
	// it is deleted here, as the page is leaving then.
	const [trashed, setTrashed] = useState(Boolean(note?.deletedAt));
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
	const removed = useRef(false);
	const empty = useRef(false);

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

	const save = (next: NoteDocument) => {
		if (removed.current || trashed) return;
		const summary = summarize(next);
		empty.current = !summary;
		// Nothing written yet: there is no note to keep.
		if (!summary && !findNote(noteId)) return;
		void saveNote(
			noteId,
			findNote(noteId)?.notebookId ?? notebookId,
			next,
			summary ?? { title: "新笔记", preview: "", text: "", has: [] },
		);
	};
	// A note emptied by hand goes when it is left. After the editor's last save.
	useEffect(
		() => () => {
			window.setTimeout(() => {
				if (empty.current && !removed.current) void eraseNotes([noteId]);
			});
		},
		[noteId],
	);
	/** The page goes too; what was just written is kept first. */
	const leaveWith = (run: () => void) => {
		editor.current?.flush();
		removed.current = true;
		back();
		run();
	};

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
						{ label: "全选", icon: "selectAll", run: () => editor.current?.selectAll() },
						{
							label: "移到其他本子…",
							icon: "move",
							opens: true,
							run: () => askMoveNotes(anchor, [noteId], note.notebookId, notebooks),
						},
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
		<div className="screen">
			{document === "failed" ? (
				<div className="empty">
					<p>这篇笔记没有读出来，返回后再打开试试</p>
				</div>
			) : document && moving ? (
				<NoteEditor ref={editor} document={document} autoFocus={fresh && !note} readOnly={trashed} onSave={save} />
			) : null}
			<Islands canGoBack>
				<IconButton icon="more" label="更多" disabled={!note} onClick={(button) => menu(from(button))} />
			</Islands>
			{trashed && note?.deletedAt ? (
				<BottomBar>
					<div className="ui-glass choosing">
						<span>还剩 {Math.max(1, daysLeft(note.deletedAt))} 天</span>
						<TextButton
							icon="restore"
							label="恢复"
							onClick={() => {
								restore([noteId]);
								setTrashed(false);
							}}
						/>
					</div>
				</BottomBar>
			) : null}
		</div>
	);
}
