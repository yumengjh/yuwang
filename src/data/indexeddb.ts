import type { Note, Notebook, NoteDocument, Repository } from "./types";

const NAME = "yuwanglu";
const VERSION = 1;
type Store = "notebooks" | "notes" | "documents";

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
			for (const store of ["notebooks", "notes", "documents"] satisfies Store[])
				request.result.createObjectStore(store, { keyPath: "id" });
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
	deleteNotebook: (id, noteIds) =>
		write(["notebooks", "notes", "documents"], (tx) => {
			tx.objectStore("notebooks").delete(id);
			for (const noteId of noteIds) {
				tx.objectStore("notes").delete(noteId);
				tx.objectStore("documents").delete(noteId);
			}
		}),
	putNote: (note, document) =>
		write(["notes", "documents"], (tx) => {
			tx.objectStore("notes").put(note);
			if (document) tx.objectStore("documents").put({ id: note.id, document });
		}),
	deleteNote: (id) =>
		write(["notes", "documents"], (tx) => {
			tx.objectStore("notes").delete(id);
			tx.objectStore("documents").delete(id);
		}),
};
