import type { Block, FolioAPI } from "@yumg/yueditor/react";
import { findAny, readDocument, saveNote, writtenElsewhere } from "../data/library";
import { summarize } from "./document";
import { openNotes } from "./syncNotes";

type Change = { document(blocks: Block[]): Block[] | null; editor(editor: FolioAPI): void };

/** One after the other, for each note: two ticks in a row must not undo each other. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(noteId: string, run: () => Promise<T>): Promise<T> {
	const turn = (turns.get(noteId) ?? Promise.resolve()).then(run);
	const done = turn
		.catch(() => {})
		.then(() => {
			if (turns.get(noteId) === done) turns.delete(noteId);
		});
	turns.set(noteId, done);
	return turn;
}

/** Change a note's text from outside of its page; whether that is done. */
export const write = (noteId: string, change: Change) =>
	inTurn(noteId, async (): Promise<boolean> => {
		for (;;) {
			const open = openNotes.get(noteId);
			const editor = open?.editor();
			if (open && editor) {
				change.editor(editor);
				return open.save();
			}
			const note = findAny(noteId);
			if (!note) return false;
			const document = await readDocument(noteId);
			// Meanwhile it was opened, or came in from another device: that is what counts.
			if (openNotes.get(noteId)?.editor() || findAny(noteId) !== note) continue;
			const next = document && change.document(document as Block[]);
			if (!next) return false;
			const kept = await saveNote(noteId, note.notebookId, next, summarize(next), true);
			// Its page may be just reading it.
			writtenElsewhere.set({ noteId });
			return kept;
		}
	});
