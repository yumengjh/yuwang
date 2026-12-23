import type { Note, Notebook, NoteDocument, Repository, Sticker, StickerPack } from "./types";

/** From the app's first name, 鱼忘录. It stays: another name would be another, empty store. */
const NAME = "yuwanglu";
/** 2: stickers. */
const VERSION = 2;
const STORES = ["notebooks", "notes", "documents", "stickerPacks", "stickers"] as const;
type Store = (typeof STORES)[number];

const done = <T>(request: IDBRequest<T>) =>
	new Promise<T>((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});

let opening: Promise<IDBDatabase> | null = null;
function open() {
	opening ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open(NAME, VERSION);
		request.onupgradeneeded = () => {
			// Only what is missing: the notes of an older version stay.
			for (const store of STORES)
				if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, { keyPath: "id" });
		};
		request.onsuccess = () => {
			// Phones close the database of an app that was in the background.
			request.result.onclose = () => {
				opening = null;
			};
			resolve(request.result);
		};
		request.onerror = () => {
			opening = null;
			reject(request.error);
		};
	});
	return opening;
}

async function transaction(stores: Store[], mode: IDBTransactionMode) {
	try {
		return (await open()).transaction(stores, mode);
	} catch (error) {
		if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
		opening = null;
		return (await open()).transaction(stores, mode);
	}
}

async function write(stores: Store[], run: (tx: IDBTransaction) => void) {
	const tx = await transaction(stores, "readwrite");
	await new Promise<void>((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
		run(tx);
	});
}

export const indexedDBRepository: Repository = {
	async load() {
		const tx = await transaction(["notebooks", "notes"], "readonly");
		const [notebooks, notes] = await Promise.all([
			done<Notebook[]>(tx.objectStore("notebooks").getAll()),
			done<Note[]>(tx.objectStore("notes").getAll()),
		]);
		return { notebooks, notes };
	},
	async readDocument(noteId) {
		const tx = await transaction(["documents"], "readonly");
		const found = await done<{ document: NoteDocument } | undefined>(tx.objectStore("documents").get(noteId));
		return found?.document ?? null;
	},
	putNotebook: (notebook) => write(["notebooks"], (tx) => tx.objectStore("notebooks").put(notebook)),
	deleteNotebook: (id) => write(["notebooks"], (tx) => tx.objectStore("notebooks").delete(id)),
	putNote: (note, document) =>
		write(["notes", "documents"], (tx) => {
			tx.objectStore("notes").put(note);
			tx.objectStore("documents").put({ id: note.id, document });
		}),
	putNotes: (notes) =>
		write(["notes"], (tx) => {
			for (const note of notes) tx.objectStore("notes").put(note);
		}),
	deleteNotes: (ids) =>
		write(["notes", "documents"], (tx) => {
			for (const id of ids) {
				tx.objectStore("notes").delete(id);
				tx.objectStore("documents").delete(id);
			}
		}),
	async loadStickers() {
		const tx = await transaction(["stickerPacks", "stickers"], "readonly");
		const [packs, stickers] = await Promise.all([
			done<StickerPack[]>(tx.objectStore("stickerPacks").getAll()),
			done<Sticker[]>(tx.objectStore("stickers").getAll()),
		]);
		return { packs, stickers };
	},
	writeStickers: ({ packs = [], stickers = [], deletePacks = [], deleteStickers = [] }) =>
		write(["stickerPacks", "stickers"], (tx) => {
			for (const pack of packs) tx.objectStore("stickerPacks").put(pack);
			for (const sticker of stickers) tx.objectStore("stickers").put(sticker);
			for (const id of deletePacks) tx.objectStore("stickerPacks").delete(id);
			for (const id of deleteStickers) tx.objectStore("stickers").delete(id);
		}),
};
