import type { Repository, VersionRecords } from "./types";

type Stores = Record<string, Map<string, unknown>>;

/** Old web views have no `structuredClone`; there it is only for plain values. */
const copyOf = <T>(value: T): T =>
	value === undefined ? value : (globalThis.structuredClone?.(value) ?? JSON.parse(JSON.stringify(value)));

/**
 * Records by name in a few stores, all in memory. `load` and `save`: where they
 * are kept as a whole, if they are; for few and small ones.
 */
export function recordsIn(load = async (): Promise<Stores> => ({}), save = async (_: Stores) => {}): VersionRecords {
	let reading: Promise<Stores> | null = null;
	let last: Promise<unknown> = Promise.resolve();
	return {
		transaction(_stores, mode, run) {
			const done = last.then(async () => {
				reading ??= load();
				const all = await reading;
				const at = (store: string) => {
					all[store] ??= new Map();
					return all[store];
				};
				const result = await run({
					get: async <T>(store: string, key: string) => copyOf(at(store).get(key)) as T | undefined,
					put: async (store, key, value) => void at(store).set(key, copyOf(value)),
					delete: async (store, key) => void at(store).delete(key),
					keys: async (store) => [...at(store).keys()].sort(),
				});
				if (mode === "readwrite") await save(all);
				return result;
			});
			last = done.catch(() => {});
			return done;
		},
	};
}

/** Nothing that outlasts the page. Notes are not listed here: a guest has one, and its editor keeps it. */
export function createMemoryRepository(): Repository {
	const sync = new Map<string, unknown>();
	return {
		load: async () => ({ notebooks: [], notes: [] }),
		readDocument: async () => null,
		putNotebook: async () => {},
		deleteNotebook: async () => {},
		putNote: async () => {},
		putNotes: async () => {},
		deleteNotes: async () => {},
		settled: async () => {},
		versions: recordsIn(),
		sync: {
			keys: async () => [...sync.keys()],
			get: async (key) => sync.get(key),
			set: async (key, value) => void sync.set(key, value),
			delete: async (key) => void sync.delete(key),
			clear: async () => sync.clear(),
		},
		loadStickers: async () => ({ packs: [], stickers: [] }),
		writeStickers: async () => {},
		loadRecordTimes: async () => [],
		readRecords: async () => null,
		writeRecords: async () => {},
		loadRequests: async () => [],
		writeRequests: async () => {},
		readKept: async () => [],
		loadKept: async () => ({ times: [], records: [] }),
		writeKept: async () => {},
		receiveKept: async () => [],
	};
}
