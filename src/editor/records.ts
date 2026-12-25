import type { ReviewRecord, ReviewRecords } from "@yumg/yueditor/react";
import { createLibrarySync, type LibraryHost, type LibrarySyncOptions } from "@yumg/yueditor/sync";
import { keep } from "../data/library";
import { repository } from "../data/repository";
import { onOtherTab } from "../data/tabs";
import { sure } from "./syncNotes";

/**
 * What was accepted or rejected in a note, by whom it was wanted and why. Kept
 * as long as the note is; the versions only know what all of it looked like.
 */

/** The oldest go when there are more in one note. */
const MOST = 500;

/** The notes that have any, and when that last changed. */
const changedAt = new Map<string, number>();

let loading: Promise<void> | null = null;
async function read() {
	const found = await repository.loadRecordTimes();
	changedAt.clear();
	for (const { id, updatedAt } of found) changedAt.set(id, updatedAt);
}
export function loadRecords() {
	loading ??= read().catch((error) => {
		// Asked again next time.
		loading = null;
		throw error;
	});
	return loading;
}
onOtherTab(({ records }) => {
	if (records && loading) loading = loading.then(read);
});

export const hasRecords = (noteId: string) => changedAt.has(noteId);

const recordsIn = async (noteId: string) => ((await repository.readRecords(noteId)) ?? []) as ReviewRecord[];

/** One after the other: each is made from what the last one left. */
let last: Promise<unknown> = Promise.resolve();
function write(noteId: string, change: (records: ReviewRecord[]) => ReviewRecord[], updatedAt = Date.now()) {
	const done = last.then(async () => {
		await loadRecords();
		// Each once: two devices may both write down what was done directly.
		const records = [...new Map(change(await recordsIn(noteId)).map((record) => [record.id, record])).values()]
			.sort((a, b) => a.at - b.at)
			.slice(-MOST);
		if (records.length) changedAt.set(noteId, updatedAt);
		else changedAt.delete(noteId);
		return keep(repository.writeRecords(noteId, records.length ? { records, updatedAt } : null), { records: true });
	});
	last = done.catch(() => {});
	return done;
}

/** For the editor of one note. */
export const recordsOf = (noteId: string, page: Pick<ReviewRecords, "onOpen" | "onClose">): ReviewRecords => ({
	...page,
	list: () => last.then(() => recordsIn(noteId)),
	add: (more) => addRecords(noteId, more),
	remove: (ids) => removeRecords(noteId, ids),
});

/** From outside of its page. */
export const addRecords = (noteId: string, more: ReviewRecord[]) => write(noteId, (records) => [...records, ...more]);

export const removeRecords = (noteId: string, ids: string[]) =>
	write(noteId, (records) => records.filter(({ id }) => !ids.includes(id)));

/** With their notes, for good. */
export async function forgetRecords(noteIds: string[]) {
	await loadRecords();
	for (const id of noteIds) if (changedAt.has(id)) await write(id, () => []);
}

/* ----------------------------------- sync ---------------------------------- */

/** Not the id of the note: that one is taken, by its text. */
const PREFIX = "records-";
const noteOf = (id: string) => id.slice(PREFIX.length);

/** The records of a note are one document, each a block of it: two devices that add some have all. */
const host: LibraryHost = {
	items: () =>
		[...changedAt].map(([noteId, updatedAt]) => ({
			id: PREFIX + noteId,
			type: "records",
			props: { updatedAt },
			version: updatedAt,
		})),
	put({ id, props }, blocks) {
		const updatedAt = props.updatedAt as number;
		const noteId = noteOf(id);
		// Known at once: what is missing counts as removed.
		changedAt.set(noteId, updatedAt);
		return sure(
			write(
				noteId,
				(records) => (blocks ? blocks.map((block) => JSON.parse(block.props?.json as string) as ReviewRecord) : records),
				updatedAt,
			),
		);
	},
	async remove(ids) {
		for (const id of ids) changedAt.delete(noteOf(id));
		for (const id of ids) await sure(write(noteOf(id), () => []));
	},
	async read(id) {
		await last;
		if (!changedAt.has(noteOf(id))) return null;
		return (await recordsIn(noteOf(id))).map((record) => ({
			id: record.id,
			type: "record",
			props: { json: JSON.stringify(record) },
		}));
	},
};

export const createRecordSync = (options: Omit<LibrarySyncOptions, "host" | "name">) =>
	createLibrarySync({ ...options, name: "records", host });
