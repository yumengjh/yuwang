export interface Notebook {
	id: string;
	name: string;
	/** Missing in notebooks from when they had a color: see `emojiOf`. */
	emoji?: string;
	color?: string;
	createdAt: number;
}

/** What a note can be searched for besides its text. */
export const NOTE_PARTS = ["todo", "image", "board", "attachment"] as const;
export type NotePart = (typeof NOTE_PARTS)[number];

/** What lists and the search need. The document is kept apart, and read when a note opens. */
export interface Note {
	id: string;
	notebookId: string;
	title: string;
	preview: string;
	createdAt: number;
	updatedAt: number;
	/** All the text, a line for each block. Missing in notes from before the search. */
	text?: string;
	has?: NotePart[];
	/** A small picture for lists, and what it was made from. */
	thumb?: string;
	thumbOf?: string;
	pinned?: boolean;
	/** In "recently deleted" since then. */
	deletedAt?: number;
}

/** A note's document, in the editor's own format. Only src/editor looks inside. */
export type NoteDocument = unknown[];

export interface Sticker {
	id: string;
	name: string;
	/** Such as image/webp. */
	type: string;
	/** The file itself. Never an address: those end with the app. */
	bytes: ArrayBuffer;
	createdAt: number;
}

export interface StickerPack {
	id: string;
	name: string;
	/** Which ones, in order. Each sticker is in one pack. */
	stickers: string[];
	/** Among the packs. */
	order: number;
}

/** What belongs together is written together. */
export interface StickerChange {
	packs?: StickerPack[];
	stickers?: Sticker[];
	/** For good. Notes keep the stickers they have: those are part of the note. */
	deletePacks?: string[];
	deleteStickers?: string[];
}

/**
 * Where notes are kept. Another store (SQLite, files, a server) implements this.
 * All there is can be read through it, for moving to another phone one day;
 * only the settings are elsewhere, in settings.ts.
 */
export interface Repository {
	load(): Promise<{ notebooks: Notebook[]; notes: Note[] }>;
	readDocument(noteId: string): Promise<NoteDocument | null>;
	putNotebook(notebook: Notebook): Promise<void>;
	/** Only the notebook: its notes are written or deleted on their own. */
	deleteNotebook(id: string): Promise<void>;
	/** A note with its document. */
	putNote(note: Note, document: NoteDocument): Promise<void>;
	/** Only what lists show. */
	putNotes(notes: Note[]): Promise<void>;
	/** For good, with their documents. */
	deleteNotes(ids: string[]): Promise<void>;
	loadStickers(): Promise<{ packs: StickerPack[]; stickers: Sticker[] }>;
	writeStickers(change: StickerChange): Promise<void>;
}
