import type { Block, FolioAPI } from "@yumg/yueditor/react";
import { todoPlugin } from "@yumg/yuetodo";
import { endOf, isTodo } from "@yumg/yuetodo/tasks";
import "@yumg/yuetodo/style.css";
import { findAny, getLibrary, newId, readDocument, saveNote, writtenElsewhere } from "../data/library";
import type { Note, NoteDocument } from "../data/types";
import { emptyDocument, summarize } from "./document";
import { openNotes } from "./syncNotes";

/** Dates, importance, steps and finished to-dos: in every note's editor the same one. */
export const todos = todoPlugin();

/** What the page of all to-dos can change. Undefined takes it away. */
export type TaskChange = {
	checked?: boolean;
	important?: true | undefined;
};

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

/** What is undefined goes. */
function merged(block: Block, props: TaskChange): Block {
	const next = Object.entries({ ...block.props, ...props }).filter(([, value]) => value !== undefined);
	return { ...block, props: Object.fromEntries(next) };
}

/** Change a note's text from outside of its page; whether that is done. */
const write = (noteId: string, change: Change) =>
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

export const changeTask = (noteId: string, taskId: string, props: TaskChange) =>
	write(noteId, {
		document: (blocks) =>
			blocks.some((block) => block.id === taskId)
				? blocks.map((block) => (block.id === taskId ? merged(block, props) : block))
				: null,
		editor: (editor) => editor.updateBlocks([taskId], { props }),
	});

/** The note that to-dos are written into from their own page; none before the first one. */
export const inboxOf = (notes: Note[]) =>
	notes.filter((note) => note.inbox).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))[0];

/** The block a new to-do comes after: the last one of the to-dos there, with what is beneath it. */
function lastTodo(blocks: Block[]): string | null {
	for (let i = blocks.length - 1; i >= 0; i--) if (isTodo(blocks[i])) return blocks[endOf(blocks, i) - 1].id;
	return blocks.at(-1)?.id ?? null;
}

let starting: Promise<boolean> | null = null;

/** Write one down; the first one begins the note for them, in the notebook given. */
export async function addTask(
	text: string,
	facts: { due?: string; important?: true },
	notebookId: string,
): Promise<boolean> {
	// Two in a row: the second goes into the note that the first one begins.
	await starting;
	const todo: Block = {
		id: newId(),
		type: "todo",
		props: { checked: false, indent: 0, ...facts },
		content: [{ text }],
	};
	const inbox = inboxOf(getLibrary().notes);
	if (inbox)
		return write(inbox.id, {
			document(blocks) {
				const after = blocks.findIndex((block) => block.id === lastTodo(blocks)) + 1;
				return [...blocks.slice(0, after), todo, ...blocks.slice(after)];
			},
			editor: (editor) => editor.store.insertAfter(lastTodo(editor.getBlocks()), [todo]),
		});
	const [heading] = emptyDocument() as Block[];
	const document: NoteDocument = [{ ...heading, content: [{ text: "待办" }] }, todo];
	starting = saveNote(newId(), notebookId, document, summarize(document), true, { inbox: true }).finally(() => {
		starting = null;
	});
	return starting;
}
