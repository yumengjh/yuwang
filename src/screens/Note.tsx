import { useEffect, useRef, useState } from "react";
import { back, showOverlay } from "../app/router";
import { longDate } from "../data/dates";
import { deleteNote, findNote, readDocument, saveNote, useLibrary } from "../data/library";
import type { NoteDocument } from "../data/types";
import { emptyDocument, summarize } from "../editor/document";
import { NoteEditor } from "../editor/NoteEditor";
import { type Anchor, from, Menu } from "../ui/Overlay";
import { IconButton, Islands } from "../ui/Screen";
import { askMoveNote } from "./overlays";

export function NoteScreen({ noteId, notebookId, fresh }: { noteId: string; notebookId: string; fresh?: boolean }) {
	const { notebooks, notes } = useLibrary();
	const note = notes.find((each) => each.id === noteId);
	const [document, setDocument] = useState<NoteDocument | "failed" | null>(() => (fresh && !note ? emptyDocument() : null));
	// Setting up the editor takes a moment, in which the page could not start to
	// move: let it start first.
	const [moving, setMoving] = useState(false);
	useEffect(() => {
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setMoving(true));
		});
		return () => cancelAnimationFrame(frame);
	}, []);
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

	const menu = (anchor: Anchor) => {
		if (!note) return;
		showOverlay(
			<Menu
				anchor={anchor}
				label="更多"
				groups={[
					[{ label: "移到其他本子…", icon: "move", opens: true, run: () => askMoveNote(anchor, note, notebooks) }],
					[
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
					],
				]}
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
				<NoteEditor document={document} autoFocus={fresh && !note} onSave={save} />
			) : null}
			<Islands canGoBack>
				<IconButton icon="more" label="更多" disabled={!note} onClick={(button) => menu(from(button))} />
			</Islands>
		</div>
	);
}
