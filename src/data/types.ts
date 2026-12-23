export interface Notebook {
	id: string;
	name: string;
	color: NotebookColor;
	createdAt: number;
}

export const NOTEBOOK_COLORS = ["blue", "teal", "green", "yellow", "orange", "pink", "purple", "gray"] as const;
export type NotebookColor = (typeof NOTEBOOK_COLORS)[number];

/** What lists show. The text itself is kept apart, and read when a note opens. */
export interface Note {
	id: string;
	notebookId: string;
	title: string;
	preview: string;
	createdAt: number;
	updatedAt: number;
}

/** A note's document, in the editor's own format. Only src/editor looks inside. */
export type NoteDocument = unknown[];

/** Where notes are kept. Another store (SQLite, files, a server) implements this. */
export interface Repository {
	load(): Promise<{ notebooks: Notebook[]; notes: Note[] }>;
	readDocument(noteId: string): Promise<NoteDocument | null>;
	putNotebook(notebook: Notebook): Promise<void>;
	/** Also deletes the notes in it. */
	deleteNotebook(id: string, noteIds: string[]): Promise<void>;
	/** Without a document, only what lists show is written. */
	putNote(note: Note, document?: NoteDocument): Promise<void>;
	deleteNote(id: string): Promise<void>;
}
