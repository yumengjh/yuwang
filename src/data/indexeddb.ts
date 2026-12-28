import type {
	KeptRecord,
	Note,
	Notebook,
	NoteDocument,
	Repository,
	Sticker,
	StickerPack,
	SyncRecords,
	VersionRecords,
} from "./types";

/** From the app's first name, 鱼忘录. It stays: another name would be another, empty store. */
const NAME = "yuwanglu";
/** 2: stickers. 3: versions of notes, and what the sync remembers. 4: what was accepted and rejected in notes. 5: what AI tools ask for. 6: what plugins of the editor keep. */
const VERSION = 6;
const STORES = ["notebooks", "notes", "documents", "stickerPacks", "stickers", "records", "requests"] as const;
/** The records of these have no id inside; the editor names them. */
const VERSION_STORES = ["version:catalog", "version:versions", "version:nodes", "version:blocks"] as const;
const NAMED_STORES = [...VERSION_STORES, "sync"] as const;
const KEPT = "kept";
type Store = (typeof STORES)[number] | (typeof NAMED_STORES)[number] | typeof KEPT;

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
			const has = request.result.objectStoreNames;
			for (const store of STORES) if (!has.contains(store)) request.result.createObjectStore(store, { keyPath: "id" });
			for (const store of NAMED_STORES) if (!has.contains(store)) request.result.createObjectStore(store);
			if (has.contains(KEPT)) return;
			const kept = request.result.createObjectStore(KEPT, { keyPath: ["name", "doc", "key"] });
			kept.createIndex("doc", "doc");
			// Secrets have no `open`, and so are not in it.
			kept.createIndex("times", ["open", "name", "doc", "key", "at"]);
		};
		request.onsuccess = () => {
			// Phones close the database of an app that was in the background.
			request.result.onclose = () => {
				opening = null;
			};
			// A newer version of the app opened in another tab: let it upgrade.
			request.result.onversionchange = () => {
				request.result.close();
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

/** How many are being written now. */
let writing = 0;
async function counted<T>(run: () => Promise<T>) {
	writing++;
	try {
		return await run();
	} finally {
		writing--;
	}
}

/** One write may lead to the next, such as a note's to its version's: done is when it stays quiet. */
async function settled() {
	for (let quiet = 0; quiet < 4; quiet = writing ? 0 : quiet + 1) await new Promise((next) => setTimeout(next, 50));
}

const write = (stores: Store[], run: (tx: IDBTransaction) => void) => counted(() => writeNow(stores, run));
async function writeNow(stores: Store[], run: (tx: IDBTransaction) => void) {
	const tx = await transaction(stores, "readwrite");
	await new Promise<void>((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = () => reject(tx.error);
		tx.onabort = () => reject(tx.error);
		run(tx);
	});
}

const versions: VersionRecords = {
	async transaction(stores, mode, run) {
		const tx = await transaction(
			stores.map((store) => `version:${store}` as Store),
			mode,
		);
		const finished = new Promise<void>((resolve, reject) => {
			tx.oncomplete = () => resolve();
			tx.onabort = () => reject(tx.error ?? new DOMException("Aborted", "AbortError"));
		});
		// Awaited below; one that fails first is not left without a listener.
		finished.catch(() => {});
		const at = (store: string) => tx.objectStore(`version:${store}`);
		try {
			const result = await run({
				get: (store, key) => done(at(store).get(key)),
				put: async (store, key, value) => void (await done(at(store).put(value, key))),
				delete: async (store, key) => void (await done(at(store).delete(key))),
				keys: async (store) => (await done(at(store).getAllKeys())) as string[],
			});
			await finished;
			return result;
		} catch (error) {
			try {
				tx.abort();
			} catch {
				// Over already.
			}
			throw error;
		}
	},
};

const sync: SyncRecords = {
	async keys() {
		return done((await transaction(["sync"], "readonly")).objectStore("sync").getAllKeys()) as Promise<string[]>;
	},
	async get(key) {
		return done((await transaction(["sync"], "readonly")).objectStore("sync").get(key));
	},
	set: (key, value) => write(["sync"], (tx) => tx.objectStore("sync").put(value, key)),
	delete: (key) => write(["sync"], (tx) => tx.objectStore("sync").delete(key)),
	clear: () => write(["sync"], (tx) => tx.objectStore("sync").clear()),
};

/* What plugins keep. */

const keyOf = ({ name, doc, key }: Pick<KeptRecord, "name" | "doc" | "key">) => [name, doc, key];
/** All that begin with these: an array comes after any text. */
const from = (...parts: string[]) => IDBKeyRange.bound(parts, [...parts, []]);
const stored = (record: KeptRecord) => (record.secret ? record : { ...record, open: 1 });
function plain(found: KeptRecord & { open?: 1 }): KeptRecord {
	const { open: _, ...record } = found;
	return record;
}
function putKept(store: IDBObjectStore, record: KeptRecord) {
	if (record.value === null) store.delete(keyOf(record));
	else store.put(stored(record));
}

const kept: Pick<Repository, "readKept" | "loadKept" | "writeKept" | "receiveKept"> = {
	async readKept({ name, doc, key }) {
		const store = (await transaction([KEPT], "readonly")).objectStore(KEPT);
		const range =
			name === undefined ? undefined : doc === undefined ? from(name) : key === undefined ? from(name, doc) : [name, doc, key];
		const asked = range === undefined && doc !== undefined ? store.index("doc").getAll(doc) : store.getAll(range);
		return (await done<KeptRecord[]>(asked)).map(plain);
	},
	async loadKept(whole) {
		const store = (await transaction([KEPT], "readonly")).objectStore(KEPT);
		const times: Awaited<ReturnType<Repository["loadKept"]>>["times"] = [];
		// From the index alone: conversations are long, and there may be many.
		const walking = store.index("times").openKeyCursor();
		const walked = new Promise<void>((resolve, reject) => {
			walking.onerror = () => reject(walking.error);
			walking.onsuccess = () => {
				const cursor = walking.result;
				if (!cursor) return resolve();
				const [, name, doc, key, at] = cursor.key as [number, string, string, string, number];
				times.push({ name, doc, key, at });
				cursor.continue();
			};
		});
		const [records, keys] = await Promise.all([done<KeptRecord[]>(store.getAll(from(whole))), done(store.getAllKeys()), walked]);
		// Secrets are not in that index: those that are left. They are few, and small.
		const open = new Set(times.map((each) => JSON.stringify(keyOf(each))));
		for (const [name, doc, key] of keys as string[][]) {
			if (open.has(JSON.stringify([name, doc, key]))) continue;
			for (const { at, secret } of await kept.readKept({ name, doc, key })) if (secret) times.push({ name, doc, key, at, secret });
		}
		return { times, records: records.map(plain) };
	},
	writeKept: (records) =>
		write([KEPT], (tx) => {
			for (const record of records) putKept(tx.objectStore(KEPT), record);
			// The page may be about to close: do not wait for the answers.
			tx.commit?.();
		}),
	async receiveKept(changes) {
		const stayed: KeptRecord[] = [];
		await write([KEPT], (tx) => {
			const store = tx.objectStore(KEPT);
			for (const { record, was } of changes) {
				const looking = store.get(keyOf(record));
				looking.onsuccess = () => {
					const here = looking.result as KeptRecord | undefined;
					if (here?.at === was) putKept(store, record);
					else stayed.push(here ? plain(here) : { ...record, value: null });
				};
			}
		});
		return stayed;
	},
};

export const indexedDBRepository: Repository = {
	...kept,
	settled,
	versions: { transaction: (...asked) => counted(() => versions.transaction(...asked)) },
	sync,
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
	async loadRecordTimes() {
		const tx = await transaction(["records"], "readonly");
		const found = await done<{ id: string; updatedAt: number }[]>(tx.objectStore("records").getAll());
		return found.map(({ id, updatedAt }) => ({ id, updatedAt }));
	},
	async readRecords(noteId) {
		const tx = await transaction(["records"], "readonly");
		const found = await done<{ records: unknown[] } | undefined>(tx.objectStore("records").get(noteId));
		return found?.records ?? null;
	},
	writeRecords: (id, kept) =>
		write(["records"], (tx) => {
			if (kept) tx.objectStore("records").put({ id, ...kept });
			else tx.objectStore("records").delete(id);
		}),
	loadRequests: async () => done((await transaction(["requests"], "readonly")).objectStore("requests").getAll()),
	writeRequests: (put, gone) =>
		write(["requests"], (tx) => {
			for (const request of put) tx.objectStore("requests").put(request);
			for (const id of gone) tx.objectStore("requests").delete(id);
		}),
};
