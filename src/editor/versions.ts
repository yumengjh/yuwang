import type { Block } from "@yumg/yueditor/react";
import { type KVStore, StoredVersionStore } from "@yumg/yueditor/versions";
import { repository } from "../data/repository";
import type { NoteDocument } from "../data/types";
import { versionsDue } from "./syncVersions";

/**
 * Versions of notes. The editor saves, compares and restores them; here is
 * where it keeps them, how a history begins, and how it ends with its note.
 * One store for all notes: the same picture in two versions, or in two notes,
 * takes its place once.
 */
const versionsIn = (store: KVStore, now?: () => number) =>
	new StoredVersionStore(store, { capture: () => ({ blocks: [] }), now });

const erased = new Set<string>();

/** For the editor of one note. */
export function versionStoreOf(noteId: string): KVStore {
	erased.delete(noteId);
	return {
		async transaction(stores, mode, run) {
			// Leaving a note saves a version of it. Not when it was just erased.
			if (erased.has(noteId)) throw new Error("The note was erased");
			const result = await repository.versions.transaction(stores, mode, run);
			if (mode === "readwrite") versionsDue(noteId);
			return result;
		},
	};
}

/** Those of these notes that have any here. */
export async function hasVersions(noteIds: string[]) {
	const versions = versionsIn(repository.versions);
	const found = await Promise.all(noteIds.map((id) => versions.list(id, { limit: 1 })));
	return noteIds.filter((_, i) => found[i].length);
}

/**
 * The editor saves what is written from now on. A note from before it had
 * versions would lose what it was: that becomes the first one, with its date.
 */
export async function keepFirst(store: KVStore, noteId: string, document: NoteDocument, writtenAt: number) {
	const versions = versionsIn(store, () => writtenAt);
	if ((await versions.list(noteId, { limit: 1 })).length) return;
	await versions.create(noteId, { kind: "auto" }, { blocks: document as Block[] });
}

/** As it is now, before something else than its page changes much of it. */
export const keepVersion = (noteId: string, blocks: Block[]) =>
	versionsIn(versionStoreOf(noteId)).create(noteId, { kind: "auto" }, { blocks });

/** With their notes, for good. */
export async function forgetVersions(noteIds: string[]) {
	for (const id of noteIds) erased.add(id);
	const versions = versionsIn(repository.versions);
	let some = false;
	for (const noteId of noteIds) {
		for (const { id } of await versions.list(noteId)) {
			await versions.remove(id);
			some = true;
		}
		versionsDue(noteId, "erased");
	}
	if (some) await versions.collectGarbage();
}
