import { createEditorStorage, memoryDriver, type StorageDriver } from "@yumg/yueditor/storage";
import { GUEST } from "../data/guest";
import { keep, onRemoteChange } from "../data/library";
import { repository } from "../data/repository";
import { onOtherTab } from "../data/tabs";
import type { KeptId, KeptRecord } from "../data/types";

/**
 * Where the editor's plugins keep things: with the notes, in the app's own
 * database. A plugin says what it is and of which note; the app does not look
 * inside. What is synced of it, and how, is in syncKept.ts. See docs/sync.md.
 */

/**
 * What the assistant keeps for all notes, by "kind/id". AI tools outside read
 * and write the same on the server, one by one; all else goes by note.
 */
export const SETTINGS = "agent/settings";

/** The server takes 512 KB for one, with what is around it. */
const LARGEST = 400 << 10;
const LONGEST_ID = 128;

/** Refused here, on every device: else it would be on this one only, and nobody would know why. */
function check({ name, key, value }: KeptRecord) {
	if (name !== SETTINGS || value === null) return;
	if (key.length > LONGEST_ID) throw new Error(`The id is too long: ${key}`);
	if (new TextEncoder().encode(JSON.stringify(value)).length > LARGEST) throw new Error(`Too large to be kept: ${key}`);
}

const listeners = new Set<(records: KeptRecord[]) => void>();
const tell = (records: KeptRecord[]) => {
	for (const listener of [...listeners]) listener(records);
};

/** Notes that are gone for good: their page may still save as it closes. */
const erased = new Set<string>();
/** Its page opens: it may have come back from another device. */
export const keepsAgain = (noteId: string) => void erased.delete(noteId);

const driver: StorageDriver = {
	read: (query) => repository.readKept(query),
	async write(records) {
		const kept = records.filter(({ doc, value }) => value === null || !erased.has(doc));
		if (!kept.length) return;
		kept.forEach(check);
		const writing = repository.writeKept(kept).then(() => {
			for (const record of kept) note(record);
		});
		if (!(await keep(writing, { kept }))) throw new Error("Not saved");
	},
	subscribe(listener) {
		listeners.add(listener);
		return () => void listeners.delete(listener);
	},
};

/** One for all editors. On a computer that is not one's own nothing outlasts the page. */
export const storage = createEditorStorage(GUEST ? memoryDriver() : driver);

/** With their notes, for good. */
export async function forgetKept(noteIds: string[]) {
	for (const id of noteIds) erased.add(id);
	for (const id of noteIds) await storage.forgetDocument(id);
}

/* ------------------------------- for the sync ------------------------------ */

/** What the sync knows without asking the store: when each was changed, and what the settings are. */
export interface Known {
	at: number;
	/** Only of settings. */
	value?: unknown;
}
export interface KeptGroup {
	name: string;
	/** The note; "" for all of them. */
	doc: string;
	/** By key. */
	records: Map<string, Known>;
}

const groups = new Map<string, KeptGroup>();
const secrets = new Map<string, KeptGroup>();
const groupId = ({ name, doc }: Pick<KeptId, "name" | "doc">) => `${name}:${doc}`;
/** All but secrets, by id. Empty ones are none. */
export const keptGroups: ReadonlyMap<string, KeptGroup> = groups;
/** Only secrets. */
export const secretGroups: ReadonlyMap<string, KeptGroup> = secrets;

let loaded = false;
/** Written while the store is being read: what is read of them may be older. */
let meanwhile: Set<string> | null = null;
const idOf = ({ name, doc, key }: KeptId) => JSON.stringify([name, doc, key]);
/** As it is in the store now. */
function note({ name, doc, key, at, value, secret }: Omit<KeptRecord, "value"> & { value?: unknown }) {
	if (!loaded) return;
	meanwhile?.add(idOf({ name, doc, key }));
	const all = secret ? secrets : groups;
	const id = groupId({ name, doc });
	const group = all.get(id) ?? { name, doc, records: new Map<string, Known>() };
	if (value === null) group.records.delete(key);
	// Without what is undefined, as it comes back from the server.
	else group.records.set(key, name === SETTINGS ? { at, value: JSON.parse(JSON.stringify(value)) } : { at });
	if (group.records.size) all.set(id, group);
	else all.delete(id);
}

/** Before a sync begins: one that is missing would count as removed. */
export async function loadKept() {
	const newer = new Set<string>();
	meanwhile = newer;
	groups.clear();
	secrets.clear();
	loaded = true;
	try {
		const { times, records } = await repository.loadKept(SETTINGS);
		meanwhile = null;
		for (const each of times) if (each.name !== SETTINGS && !newer.has(idOf(each))) note(each);
		for (const each of records) if (!newer.has(idOf(each))) note(each);
	} catch (error) {
		loaded = false;
		throw error;
	} finally {
		meanwhile = null;
	}
}

onOtherTab(async ({ kept }) => {
	if (!kept) return;
	tell(kept);
	if (!loaded) return;
	// Of two that come close together, only the store knows which one was last.
	try {
		for (const { name, doc, key, at, secret } of kept) {
			const [record] = await repository.readKept({ name, doc, key });
			note(record ?? { name, doc, key, at, value: null, secret });
		}
		onRemoteChange();
	} catch (error) {
		console.error(error);
	}
});

/**
 * Takes in what the sync has decided. Known at once; what was written here
 * meanwhile stays, and is synced the next time. Says whether it is kept.
 */
export async function receiveKept(records: KeptRecord[]) {
	const changes = records.map((record) => {
		const group = (record.secret ? secrets : groups).get(groupId(record));
		return { record, was: group?.records.get(record.key)?.at };
	});
	records.forEach(note);
	const stayed = new Set<string>();
	/** Who has it open goes by the time: what was decided has to be later than what they have. */
	const told: KeptRecord[] = [];
	const writing = repository.receiveKept(changes).then((others) => {
		for (const other of others) {
			note(other);
			stayed.add(idOf(other));
		}
		for (const { record, was = 0 } of changes)
			if (!stayed.has(idOf(record))) told.push({ ...record, at: Math.max(record.at, was + 1) });
	});
	const done = await keep(writing, { kept: told });
	if (done) tell(told);
	// Known is only what is kept: else it would count as here, and never come again.
	else await loadKept();
	return done;
}
