import { useEffect, useRef, useState } from "react";
import { back, showOverlay } from "../app/router";
import { longDate } from "../data/dates";
import { deleteNote, findNote, readDocument, saveNote, useLibrary } from "../data/library";
import type { NoteDocument } from "../data/types";
import { emptyDocument, summarize } from "../editor/document";
import { NoteEditor } from "../editor/NoteEditor";
import { Sheet } from "../ui/Overlay";
import { BackButton, IconButton } from "../ui/Screen";
import { askMoveNote } from "./overlays";

export function NoteScreen({ noteId, notebookId, fresh }: { noteId: string; notebookId: string; fresh?: boolean }) {
	const { notebooks, notes } = useLibrary();
	const note = notes.find((each) => each.id === noteId);
	const [document, setDocument] = useState<NoteDocument | "failed" | null>(() => (fresh && !note ? emptyDocument() : null));
	const [writing, setWriting] = useState(false);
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
		if (removed.current) return;
		const summary = summarize(next);
		empty.current = !summary;
		// Nothing written yet: there is no note to keep.
		if (!summary && !findNote(noteId)) return;
		void saveNote(noteId, findNote(noteId)?.notebookId ?? notebookId, next, summary ?? { title: "新笔记", preview: "" });
	};
	// A note emptied by hand goes when it is left. After the editor's last save.
	useEffect(
		() => () => {
			window.setTimeout(() => {
				if (empty.current && !removed.current) void deleteNote(noteId, { silent: true });
			});
		},
		[noteId],
	);

	const home = notebooks.find((each) => each.id === (note?.notebookId ?? notebookId));
	const menu = () => {
		if (!note) return;
		showOverlay(
			<Sheet
				title={note.title}
				note={`创建于${longDate(note.createdAt)}`}
				choices={[
					{ label: "移到其他本子", icon: "move", stays: true, run: () => askMoveNote(note, notebooks) },
					{
						label: "删除笔记",
						icon: "trash",
						danger: true,
						run: () => {
							removed.current = true;
							back();
							void deleteNote(noteId);
						},
					},
				]}
			/>,
		);
	};

	return (
		<div
			className="screen note"
			onFocus={(e) => setWriting(e.target.matches("[contenteditable], textarea, input"))}
			onBlur={() => setWriting(false)}
		>
			<header className="bar">
				<div className="bar-side">
					<BackButton label={home?.name ?? "笔记"} />
				</div>
				<span className="bar-note">{note ? longDate(note.updatedAt) : "新笔记"}</span>
				<div className="bar-side end">
					{writing ? (
						<IconButton
							icon="done"
							label="完成"
							strong
							onClick={() => (window.document.activeElement as HTMLElement | null)?.blur()}
						/>
					) : null}
					{/* Last, so that it stays put when a touch ends the writing and "done" goes. */}
					<IconButton icon="more" label="更多" disabled={!note} onClick={menu} />
				</div>
			</header>
			{document === "failed" ? (
				<div className="empty">
					<p>这篇笔记没有读出来</p>
					<small>内容还在，返回后再打开试试</small>
				</div>
			) : document ? (
				<NoteEditor document={document} autoFocus={fresh && !note} onSave={save} />
			) : null}
		</div>
	);
}
