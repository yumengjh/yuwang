import type { Task } from "@yumg/yuetodo/tasks";

export interface Notebook {
	id: string;
	name: string;
	/** Missing in notebooks from when they had a color: see `emojiOf`. */
	emoji?: string;
	color?: string;
	createdAt: number;
	/** The to-dos in it are not on their page. */
	noTodos?: boolean;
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
	/** Its to-dos, where it has any. Missing in notes from before the page of all to-dos. */
	tasks?: Task[];
	/** Finished to-dos are put away while it is open. */
	hideDone?: boolean;
	/** Its to-dos are not on the page of all to-dos. */
	noTodos?: boolean;
	/** To-dos written down on their page go here. There is one, unless two devices each began one. */
	inbox?: boolean;
	/** A small picture for lists, and what it was made from. */
	thumb?: string;
	thumbOf?: string;
	pinned?: boolean;
	/** Opens to read, or to write. Missing: as the setting says. */
	readOnly?: boolean;
	/** What this device had of that note when another one had changed the same. */
	conflictOf?: string;
	/** In "recently deleted" since then. */
	deletedAt?: number;
}

/** A note's document, in the editor's own format. Only src/editor looks inside. */
export type NoteDocument = unknown[];

/**
 * Where the versions of all notes are: records by name, in a few stores. What
 * they mean is the editor's business; only src/editor/versions.ts uses them.
 */
export interface VersionRecords {
	transaction<T>(
		stores: readonly string[],
		mode: "readonly" | "readwrite",
		run: (tx: VersionTransaction) => Promise<T>,
	): Promise<T>;
}
export interface VersionTransaction {
	get<T>(store: string, key: string): Promise<T | undefined>;
	put<T>(store: string, key: string, value: T): Promise<void>;
	delete(store: string, key: string): Promise<void>;
	/** In order. */
	keys(store: string): Promise<string[]>;
}

/** Only the sync in src/editor knows what they mean. */
export interface SyncRecords {
	keys(): Promise<string[]>;
	get(key: string): Promise<unknown>;
	set(key: string, value: unknown): Promise<void>;
	delete(key: string): Promise<void>;
	clear(): Promise<void>;
}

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
	/** For good, with their documents. Their versions go by `forgetVersions`, their records by `forgetRecords`. */
	deleteNotes(ids: string[]): Promise<void>;
	/** Once nothing is being written any more, nor about to be. */
	settled(): Promise<void>;
	versions: VersionRecords;
	/** What the sync remembers. With the notes, so that they are lost together or not at all. */
	sync: SyncRecords;
	loadStickers(): Promise<{ packs: StickerPack[]; stickers: Sticker[] }>;
	writeStickers(change: StickerChange): Promise<void>;
	/** The notes with records of what was accepted and rejected in them. */
	loadRecordTimes(): Promise<{ id: string; updatedAt: number }[]>;
	/** Only src/editor/records.ts knows what is in one. */
	readRecords(noteId: string): Promise<unknown[] | null>;
	/** All of a note; null: it has none any more. */
	writeRecords(noteId: string, kept: { records: unknown[]; updatedAt: number } | null): Promise<void>;
	/** What AI tools ask for. Only src/editor/requests.ts knows what is in one. */
	loadRequests(): Promise<{ id: string }[]>;
	writeRequests(put: { id: string }[], gone: string[]): Promise<void>;
}
