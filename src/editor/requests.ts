import {
	applyChanges,
	blockIdOf,
	fitChange,
	makeRecord,
	type ReviewChange,
	type ReviewRecord,
} from "@yumg/yueditor/review";
import { createLibrarySync, type LibraryHost, type LibrarySyncOptions } from "@yumg/yueditor/sync";
import type { Block, ReviewDecision } from "@yumg/yueditor/react";
import { emojiOf, NOTEBOOK_EMOJIS } from "../data/emoji";
import {
	addNotebook,
	deleteNotebook,
	findAny,
	findNotebook,
	keep,
	moveNotes,
	pinNotes,
	restoreNotes,
	saveNote,
	setReadOnly,
	trashNotes,
	updateNotebook,
} from "../data/library";
import { repository } from "../data/repository";
import { createStore } from "../data/store";
import { onOtherTab } from "../data/tabs";
import { summarize } from "./document";
import { addRecords, removeRecords } from "./records";
import { sure } from "./syncNotes";
import { keepVersion } from "./versions";
import { write } from "./write";

/**
 * What AI tools ask for, and what was decided. The server writes what is
 * wanted, this device what was decided, never the same field: see "申请" in
 * docs/mcp.md and vendor/yueditor-mcp/src/requests.rs.
 */
export interface AgentRequest {
	id: string;
	/** `change` the blocks of `item`, `act` otherwise, a `question`, or `done` already. */
	about: "change" | "act" | "question" | "done";
	/** The key it came with, and its name. */
	agent: string;
	by: string;
	why: string;
	createdAt: number;
	item?: string;
	changes?: ReviewChange[];
	/** `create`, `flags`, `move`, `move_to_new`, `trash`, `restore`, `create_folder`, `rename_folder`, `delete_folder`, `access`. */
	do?: string;
	items?: string[];
	folder?: string;
	title?: string;
	set?: { pinned?: boolean; readOnly?: boolean };
	/** What it would like to see; `change`: and to change. */
	what?: string;
	change?: boolean;
	question?: string;
	choices?: string[];
	many?: boolean;
	withdrawnAt?: number;

	/* From here on what the devices write. */

	decisions?: Record<string, Decision>;
	answer?: Answer;
	decidedAt?: number;
	/** What the user has to say about it. */
	said?: string;
	/** It is among the records of its note. */
	noted?: true;
}
interface Decision {
	accepted: boolean;
	edited?: true;
	at: number;
}
export interface Answer {
	accepted?: boolean;
	choices?: string[];
	text?: string;
	/** The note that came of it. */
	item?: string;
}

const DAY_MS = 86_400_000;
/** The server takes one that waited longer for expired. */
const LASTS_MS = 14 * DAY_MS;
/** How long what was done or decided can be seen. */
const RECENT_MS = DAY_MS;

const store = createStore<ReadonlyMap<string, AgentRequest>>(new Map());
export const onRequests = store.subscribe;

/* ---------------------------------- asking --------------------------------- */

/** Those that nobody has decided about yet. */
const openChanges = ({ changes = [], decisions = {} }: AgentRequest) => changes.filter(({ id }) => !decisions[id]);

function isWaiting(request: AgentRequest) {
	if (request.about === "done" || request.withdrawnAt || Date.now() >= request.createdAt + LASTS_MS) return false;
	if (request.about !== "change") return !request.answer;
	const note = findAny(request.item ?? "");
	return Boolean(note && !note.deletedAt && openChanges(request).length);
}

const byAge = (a: AgentRequest, b: AgentRequest) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
const waiting = () => [...store.get().values()].filter(isWaiting).sort(byAge);

/** Changes that wait, by note, the note that was asked about first at the top. */
function changesByNote() {
	const notes = new Map<string, AgentRequest[]>();
	for (const request of waiting()) {
		if (request.about !== "change" || !request.item) continue;
		notes.set(request.item, [...(notes.get(request.item) ?? []), request]);
	}
	return notes;
}

/** All there is to see about them. Draws again when the requests change; notes that go, the page follows itself. */
export function useRequests() {
	const all = store.use();
	const recent = Date.now() - RECENT_MS;
	return {
		changes: changesByNote(),
		others: waiting().filter((request) => request.about !== "change"),
		/** Done without asking, the last one first. */
		done: [...all.values()]
			.filter((request) => request.about === "done" && request.createdAt > recent)
			.sort((a, b) => byAge(b, a)),
	};
}

const asksOf = (noteId: string) =>
	waiting().filter(({ about, item, items }) => about !== "change" && (item === noteId || items?.includes(noteId)));

/** What waits for an answer and has to do with this note, but is no change to its text. */
export function useAsksAbout(noteId: string) {
	store.use();
	return asksOf(noteId);
}

/** What is decided on as one. The versions of a block are one place, where one of them is chosen. */
export const countPlaces = (changes: readonly ReviewChange[]) =>
	new Set(changes.map((change) => (change.option === undefined ? `g ${change.group}` : `b ${blockIdOf(change)}`))).size;

/** How many places of a note wait to be decided on. */
export const countOf = (requests: AgentRequest[]) =>
	requests.reduce((sum, request) => sum + countPlaces(openChanges(request)), 0);

/** In all notes. */
export const placesNow = () => [...changesByNote().values()].reduce((sum, each) => sum + countOf(each), 0);

/** For the review in the editor: one set for each request. */
export const setsOf = (noteId: string) =>
	(changesByNote().get(noteId) ?? []).map((request) => ({
		id: request.id,
		by: request.by,
		why: request.why,
		changes: openChanges(request),
	}));

/** Requests about this note that wait, or were decided on lately: there may be something to say about them. */
export function requestsAbout(noteId: string) {
	const recent = Date.now() - RECENT_MS;
	return [...store.get().values()]
		.filter((request) => request.about === "change" && request.item === noteId)
		.filter((request) => isWaiting(request) || (request.decidedAt ?? 0) > recent)
		.sort(byAge);
}

/* --------------------------------- deciding -------------------------------- */

let loading: Promise<void> | null = null;
async function read() {
	const found = (await repository.loadRequests()) as AgentRequest[];
	store.set(new Map(found.map((request) => [request.id, request])));
}
export function loadRequests() {
	loading ??= read().catch((error) => {
		// Asked again next time.
		loading = null;
		throw error;
	});
	return loading;
}
onOtherTab(({ requests }) => {
	if (requests && loading) loading = loading.then(read);
});

function put(requests: AgentRequest[], gone: string[] = []) {
	const next = new Map(store.get());
	for (const request of requests) next.set(request.id, request);
	for (const id of gone) next.delete(id);
	store.set(next);
	return keep(repository.writeRequests(requests, gone), { requests: true });
}

function decide(id: string, changes: string[], accepted: boolean | null, edited: string[] = []) {
	const request = store.get().get(id);
	if (!request) return;
	const at = Date.now();
	const decisions = { ...request.decisions };
	for (const change of changes)
		if (accepted === null) delete decisions[change];
		else decisions[change] = { accepted, ...(edited.includes(change) && { edited: true }), at };
	const some = Object.keys(decisions).length > 0;
	return put([{ ...request, decisions, decidedAt: some ? at : undefined }]);
}

/** What was decided in the note itself; `null`: it was taken back. */
export const decided = ({ set, changes, accepted, edited }: ReviewDecision) =>
	void decide(set, changes, accepted, edited);

export const say = (id: string, said: string) => {
	const request = store.get().get(id);
	if (request) void put([{ ...request, said: said.trim() || undefined }]);
};

/** Those that can be done to the text as it is: of what belongs together all, or none. */
function fitting(blocks: Block[], changes: ReviewChange[]) {
	const now = new Map(blocks.map((block) => [block.id, block]));
	const wrong = new Set<string>();
	for (const change of changes) {
		// Nobody chooses for the user.
		if (change.option !== undefined) wrong.add(change.group);
		const { state } = fitChange(change, now.get(blockIdOf(change)));
		if (state === "conflict" || state === "gone") wrong.add(change.group);
	}
	return changes.filter(({ group }) => !wrong.has(group));
}

/**
 * All that waits for this note, without opening it. What was changed since it
 * was proposed is left to be looked at. Returns how to take it back, which does
 * nothing once the note was written in again.
 */
export async function acceptAll(noteId: string): Promise<() => Promise<void>> {
	const requests = changesByNote().get(noteId) ?? [];
	const made: { request: AgentRequest; changes: ReviewChange[] }[] = [];
	let before: Block[] = [];
	let steps = 0;
	const kept = await write(noteId, {
		document(blocks) {
			made.length = 0;
			before = blocks;
			let next = blocks;
			for (const request of requests) {
				const changes = fitting(next, openChanges(request));
				if (!changes.length) continue;
				const chosen = new Set(changes);
				next = applyChanges(next, request.changes ?? [], (change) => chosen.has(change));
				made.push({ request, changes });
			}
			return made.length ? next : null;
		},
		// It is told there what was decided.
		editor({ review }) {
			const decided = () => review.getState()?.decided ?? 0;
			steps = -decided();
			review.accept(true);
			steps += decided();
		},
	});
	if (kept && steps > 0)
		return async () => void (await write(noteId, { document: () => null, editor: ({ review }) => review.takeBack(steps) }));
	if (!kept || !made.length) return async () => {};

	await keepVersion(noteId, before).catch(console.error);
	const at = Date.now();
	const records = made.flatMap(({ request, changes }) =>
		changes.map((change) =>
			makeRecord({ ...change, why: change.why ?? request.why }, { at, by: request.by, accepted: true }),
		),
	);
	await addRecords(noteId, records);
	const all = made.map(({ request, changes }) => ({ id: request.id, changes: changes.map(({ id }) => id) }));
	for (const { id, changes } of all) await decide(id, changes, true);
	const note = findAny(noteId);
	return async () => {
		if (!note || findAny(noteId)?.updatedAt !== note.updatedAt) return;
		// Opened meanwhile: then its page writes, and has its own way back.
		if (!(await write(noteId, { document: () => before, editor: (editor) => editor.setBlocks(before) }))) return;
		await removeRecords(
			noteId,
			records.map(({ id }) => id),
		);
		for (const { id, changes } of all) await decide(id, changes, null);
	};
}

/** Do what was asked for, as if the user did it. What came of it, for the agent. */
async function carryOut(request: AgentRequest): Promise<Answer> {
	const { items = [], folder = "", title = "", set = {} } = request;
	const notes = items.filter((id) => findAny(id));
	switch (request.do) {
		case "create": {
			// The same one, should another device do it as well.
			const id = `${request.id}-note`;
			const document = (request.changes ?? []).flatMap(({ after }) => after ?? []);
			if (!findAny(id)) await sure(saveNote(id, folder, document, summarize(document), true));
			return { item: id };
		}
		case "flags":
			if (set.pinned !== undefined) pinNotes(notes, set.pinned);
			if (set.readOnly !== undefined) for (const id of notes) setReadOnly(id, set.readOnly);
			break;
		case "move":
			moveNotes(notes, folder);
			break;
		case "move_to_new":
			moveNotes(notes, addNotebook(title, NOTEBOOK_EMOJIS[0]).id);
			break;
		case "trash":
			await sure(trashNotes(notes));
			break;
		case "restore":
			restoreNotes(notes);
			break;
		case "create_folder":
			addNotebook(title, NOTEBOOK_EMOJIS[0]);
			break;
		case "rename_folder":
			updateNotebook(folder, { name: title });
			break;
		case "delete_folder":
			await deleteNotebook(folder);
			break;
		case "access":
			break;
		default:
			// Of a later version: it must not be told that it was done.
			throw new Error("这个版本的鱼忘还做不了，请更新");
	}
	return {};
}

/** Agree or not, or answer; what was asked for is done first. Throws what to tell. */
export async function answer(request: AgentRequest, said: Answer) {
	// Answered meanwhile, on another device or in another tab.
	if (store.get().get(request.id)?.answer) return;
	const text = said.text?.trim() || undefined;
	const more = said.accepted && request.about === "act" ? await carryOut(request) : {};
	const now = store.get().get(request.id) ?? request;
	const given = Object.fromEntries(Object.entries({ ...said, ...more, text }).filter(([, value]) => value !== undefined));
	await put([{ ...now, answer: given, decidedAt: Date.now() }]);
}

/** Those a card is about, by their titles; what is gone is left out. */
export const titlesOf = ({ items = [] }: AgentRequest) => items.flatMap((id) => findAny(id)?.title ?? []);
export const notebookOf = ({ folder }: AgentRequest) => {
	const notebook = findNotebook(folder);
	return notebook && `${emojiOf(notebook)} ${notebook.name}`;
};

/* --------------------------------- tidying --------------------------------- */

/** What was done directly is remembered with its note, where it can be looked up and put back. */
async function noteDone() {
	for (const request of [...store.get().values()]) {
		if (request.about !== "done" || request.noted || !request.changes?.length || !request.item) continue;
		if (!findAny(request.item)) continue;
		const { id, by, createdAt, why } = request;
		const records: ReviewRecord[] = request.changes.map((change) =>
			makeRecord(
				{ ...change, why: change.why ?? why },
				{ id: `${id}.${change.id}`, at: createdAt, by, accepted: true, direct: true },
			),
		);
		if (await addRecords(request.item, records)) {
			const now = store.get().get(id);
			if (now) await put([{ ...now, noted: true }]);
		}
	}
}

/**
 * What nobody needs any more goes. By what was done the server knows which
 * notes are an agent's own: that they are its work, and the last time.
 */
function clear() {
	const now = Date.now();
	const last = new Map<string, number>();
	for (const { about, item, createdAt } of store.get().values())
		if (about === "done" && item) last.set(item, Math.max(last.get(item) ?? 0, createdAt));
	const old = [...store.get().values()].filter((request) => {
		const age = now - request.createdAt;
		if (age > LASTS_MS) return true;
		if (request.about !== "done" || age < RECENT_MS || request.do === "create") return false;
		return (request.noted || !request.changes) && last.get(request.item ?? "") !== request.createdAt;
	});
	if (old.length)
		void put(
			[],
			old.map(({ id }) => id),
		);
}

/** After all that the server has is here. */
export async function tidyRequests() {
	await noteDone();
	clear();
}

/** They are of a server that this device leaves. */
export async function forgetRequests() {
	await loadRequests();
	await put([], [...store.get().keys()]);
}

/* ----------------------------------- sync ---------------------------------- */

const host: LibraryHost = {
	items: () =>
		[...store.get().values()].map(({ id, ...props }) => ({
			id,
			type: "request",
			props: Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined)),
		})),
	put: ({ id, props }) => sure(put([{ ...props, id } as AgentRequest])),
	remove: (ids) => sure(put([], ids)),
	read: async () => null,
};

/** Two devices each decided about some of it: all of that counts. */
function both(name: string, base: unknown, mine: unknown, theirs: unknown) {
	if (name !== "decisions") return undefined;
	const [before, here, there] = [base, mine, theirs].map((each) => (each ?? {}) as Record<string, Decision>);
	const all = { ...there };
	for (const id of new Set([...Object.keys(before), ...Object.keys(here)])) {
		if (here[id]?.at === before[id]?.at) continue;
		if (!here[id]) delete all[id];
		// About the same one. Whoever accepted it has written it into the note;
		// a no writes nothing. So the note says yes, and the agent is told the same.
		else if (all[id] && all[id].at !== before[id]?.at && all[id].accepted !== here[id].accepted)
			all[id] = here[id].accepted ? here[id] : all[id];
		else if (!all[id] || all[id].at <= here[id].at) all[id] = here[id];
	}
	return all;
}

export const createRequestSync = (options: Omit<LibrarySyncOptions, "host" | "name" | "combine">) =>
	createLibrarySync({ ...options, name: "requests", host, combine: both });
