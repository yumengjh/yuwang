import { toast } from "@yumg/float-glass/react";
import { summarize } from "../editor/document";
import { keyOf, makeThumb, type Picture } from "../editor/thumb";
import { forgetVersions } from "../editor/versions";
import { daysLeft } from "./dates";
import { repository } from "./repository";
import { settings } from "./settings";
import { createStore } from "./store";
import { onOtherTab, tellTabs, type Written } from "./tabs";
import type { Note, Notebook, NoteDocument } from "./types";

interface Library {
	status: "loading" | "ready" | "failed";
	notebooks: Notebook[];
	/** Without the deleted ones. */
	notes: Note[];
	/** Recently deleted, the last one first. */
	deleted: Note[];
}

const library = createStore<Library>({ status: "loading", notebooks: [], notes: [], deleted: [] });
export const useLibrary = library.use;
export const getLibrary = library.get;
export const newId = () => crypto.getRandomValues(new Uint32Array(3)).reduce((id, n) => id + n.toString(36), "");

const change = (part: Partial<Library>) => library.set({ ...library.get(), ...part });
/** From elsewhere hundreds may come at once: the list is not drawn for each. */
const changeQuietly = (part: Partial<Library>) => library.setQuietly({ ...library.get(), ...part });
/** The same on every device, also for two of the same moment. */
const byAge = (a: Notebook, b: Notebook) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);

/** Every note, deleted or not, into the two lists. */
function sorted(all: Note[]): Pick<Library, "notes" | "deleted"> {
	return {
		notes: all.filter((note) => !note.deletedAt),
		deleted: all.filter((note) => note.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)),
	};
}
const everything = () => [...library.get().notes, ...library.get().deleted];

/** Change some notes, in the lists and in the store. */
function changeNotes(ids: string[], part: (note: Note) => Partial<Note>) {
	const chosen = new Set(ids);
	const next: Note[] = [];
	const all = everything().map((note) => {
		if (!chosen.has(note.id)) return note;
		const changed = { ...note, ...part(note) };
		next.push(changed);
		return changed;
	});
	if (!next.length) return Promise.resolve(true);
	change(sorted(all));
	return keep(repository.putNotes(next));
}

let written = () => {};
/** After every change here, also from another tab: for the sync. */
export const onWritten = (listener: () => void) => {
	written = listener;
};

/** Writes on their way to the store. */
let writes = 0;

/** Lists change at once; a write that fails is said, never swallowed. */
export async function keep(writing: Promise<void>, what: Written = {}) {
	writes++;
	try {
		await writing;
		tellTabs(what);
		written();
		return true;
	} catch (error) {
		console.error(error);
		toast("没有保存成功，请检查剩余空间");
		return false;
	} finally {
		writes--;
	}
}

/** The text of this note was written by something else than its page. */
export const writtenElsewhere = createStore<{ noteId: string } | null>(null);
let catchingUp = 0;
onOtherTab(({ noteId, stickers, versions }) => {
	if (stickers || versions || library.get().status !== "ready") return;
	if (noteId) writtenElsewhere.set({ noteId });
	catchUp();
});

function catchUp() {
	window.clearTimeout(catchingUp);
	catchingUp = window.setTimeout(async () => {
		const before = library.get();
		const { notebooks, notes } = await repository.load();
		// Changed here meanwhile: what was read may be without it, and the sync
		// would take a note that is missing for one that was deleted.
		if (writes || library.get() !== before) return catchUp();
		change({ notebooks: notebooks.sort(byAge), ...sorted(notes) });
		written();
	}, 60);
}

export async function loadLibrary() {
	try {
		const { notebooks, notes } = await repository.load();
		if (!notebooks.length) {
			const now = Date.now();
			const first = [
				["随手记", "📝"],
				["工作", "💼"],
				["生活", "🌿"],
			];
			first.forEach(([name, emoji], i) => {
				notebooks.push({ id: newId(), name, emoji, createdAt: now + i });
			});
			await Promise.all(notebooks.map((each) => repository.putNotebook(each)));
		}
		const old = notes.filter((note) => note.deletedAt && daysLeft(note.deletedAt) <= 0).map((note) => note.id);
		library.set({
			status: "ready",
			notebooks: notebooks.sort(byAge),
			...sorted(notes.filter((note) => !old.includes(note.id))),
		});
		if (old.length) void erase(old).catch(console.error);
		void completeNotes(notes.filter((note) => note.text === undefined && !old.includes(note.id)));
	} catch (error) {
		console.error(error);
		change({ status: "failed" });
	}
}

/** Notes from before the search get their text and picture, a few at a time. */
async function completeNotes(notes: Note[]) {
	for (let i = 0; i < notes.length; i += 20) {
		const found = new Map<string, Partial<Note>>();
		for (const { id } of notes.slice(i, i + 20)) {
			try {
				const document = await repository.readDocument(id);
				const summary = document && summarize(document);
				if (!summary) {
					found.set(id, { text: "", has: [] });
					continue;
				}
				const { text, has, picture } = summary;
				found.set(id, {
					text,
					has,
					...(picture ? { thumb: await makeThumb(picture), thumbOf: keyOf(picture) } : {}),
				});
			} catch (error) {
				console.error(error);
			}
		}
		// One that was written in the meantime has them already.
		await changeNotes(
			[...found.keys()].filter((id) => findAny(id)?.text === undefined),
			(note) => found.get(note.id) ?? {},
		);
	}
}

/* ------------------------------ notebooks ------------------------------ */

export function addNotebook(name: string, emoji: string) {
	const notebook: Notebook = { id: newId(), name, emoji, createdAt: Date.now() };
	change({ notebooks: [...library.get().notebooks, notebook] });
	void keep(repository.putNotebook(notebook));
	return notebook;
}

export function updateNotebook(id: string, part: Pick<Notebook, "name" | "emoji">) {
	const old = library.get().notebooks.find((each) => each.id === id);
	if (!old) return;
	const next = { ...old, ...part };
	change({ notebooks: library.get().notebooks.map((each) => (each.id === id ? next : each)) });
	void keep(repository.putNotebook(next));
}

/** Deletes a notebook; its notes go to "recently deleted". The last one stays: notes need a place. */
export async function deleteNotebook(id: string) {
	const { notebooks, notes } = library.get();
	if (notebooks.length < 2) return;
	change({ notebooks: notebooks.filter((each) => each.id !== id) });
	const inside = notes.filter((note) => note.notebookId === id).map((note) => note.id);
	// The notes first: the notebook may only go once they are safe.
	if (await changeNotes(inside, () => ({ deletedAt: Date.now() }))) void keep(repository.deleteNotebook(id));
}

/* -------------------------------- notes -------------------------------- */

export const findAny = (id: string) => everything().find((note) => note.id === id);
export const readDocument = (id: string) => repository.readDocument(id);

export type Summary = Pick<Note, "title" | "preview" | "text" | "has"> & { picture?: Picture };

/** Of a note without any text. */
const NOTHING: Summary = { title: "新笔记", preview: "", text: "", has: [] };

/** A note with its text, into the lists and the store; says whether it is kept. */
async function writeNote(
	base: Omit<Note, "title" | "preview">,
	document: NoteDocument,
	summary: Summary | null,
	show = change,
) {
	const { picture, ...lines } = summary ?? NOTHING;
	const note: Note = { ...base, ...lines };
	const { id } = note;
	const key = picture && keyOf(picture);
	if (!picture) {
		note.thumb = undefined;
		note.thumbOf = undefined;
	}
	const all = everything();
	show(sorted(findAny(id) ? all.map((each) => (each.id === id ? note : each)) : [...all, note]));
	const kept = await keep(repository.putNote(note, document), { noteId: id });
	if (picture && key !== note.thumbOf)
		void makeThumb(picture).then((thumb) => changeNotes([id], () => ({ thumb, thumbOf: key })));
	return kept;
}

/**
 * Writes a note's text; the first time, this adds the note. `here`: written on
 * this device, not only come in from another one, so that it has a new date.
 */
export function saveNote(id: string, notebookId: string, document: NoteDocument, summary: Summary | null, here: boolean) {
	const now = Date.now();
	const old = findAny(id);
	return writeNote(
		old ? { ...old, updatedAt: here ? now : old.updatedAt } : { id, notebookId, createdAt: now, updatedAt: now },
		document,
		summary,
	);
}

/* ---------------------------- from elsewhere ---------------------------- */

/** What devices tell each other about a note. All the rest is made from its text. */
export type SyncedNote = Pick<
	Note,
	"notebookId" | "createdAt" | "updatedAt" | "pinned" | "readOnly" | "conflictOf" | "deletedAt"
>;

/** Add or replace a note; its text only if that changed too. */
export async function receiveNote(id: string, synced: SyncedNote, document?: NoteDocument) {
	const old = findAny(id);
	const { title, preview, text, has } = old ?? NOTHING;
	const note: Note = { title, preview, text, has, thumb: old?.thumb, thumbOf: old?.thumbOf, ...synced, id };
	if (document) {
		const kept = await writeNote(note, document, summarize(document), changeQuietly);
		// Its page may be just reading it.
		writtenElsewhere.set({ noteId: id });
		return kept;
	}
	changeQuietly(sorted([...everything().filter((each) => each.id !== id), note]));
	return keep(repository.putNotes([note]));
}

/**
 * What this device had of a note, as another one changed the same places and
 * the note becomes what that one wrote. `id`: a copy that takes this up too.
 */
export async function saveCopy(of: string, document: NoteDocument, id = newId()) {
	const now = Date.now();
	const old = findAny(id) ?? findAny(of);
	const { notebooks } = library.get();
	const base = { id, notebookId: old?.notebookId ?? notebooks[0].id, createdAt: now, updatedAt: now, conflictOf: of };
	return (await writeNote(base, document, summarize(document), changeQuietly)) ? { id, at: now } : null;
}

export function receiveNotebook(notebook: Notebook) {
	const others = library.get().notebooks.filter((each) => each.id !== notebook.id);
	change({ notebooks: [...others, notebook].sort(byAge) });
	return keep(repository.putNotebook(notebook));
}

/** Removed on another device; notes that still are in a notebook are seen to by `tidy`. */
export async function removeHere(ids: string[]) {
	const gone = new Set(ids);
	const { notebooks } = library.get();
	const notes = everything().filter((note) => gone.has(note.id));
	const left = notebooks.filter((each) => !gone.has(each.id));
	change({ notebooks: left, ...sorted(everything().filter((note) => !gone.has(note.id))) });
	// Two devices each kept another last one.
	if (!left.length) addNotebook("随手记", "📝");
	const kept = await Promise.all([
		...notebooks.filter((each) => gone.has(each.id)).map((each) => keep(repository.deleteNotebook(each.id))),
		notes.length ? keep(erase(notes.map((note) => note.id))) : true,
	]);
	return kept.every(Boolean);
}

/** Every note is in a notebook that there is. */
export function tidy() {
	const { notebooks, notes } = library.get();
	const homes = new Set(notebooks.map((each) => each.id));
	const lost = notes.filter((note) => !homes.has(note.notebookId)).map((note) => note.id);
	if (lost.length) moveNotes(lost, notebooks[0].id);
}

/**
 * Two devices that meet for the first time both have a "随手记", for one: of
 * notebooks that look the same the oldest takes the notes of the others.
 */
export async function joinNotebooks() {
	const kept = new Map<string, Notebook>();
	for (const notebook of library.get().notebooks) {
		const look = `${notebook.emoji ?? notebook.color} ${notebook.name}`;
		const first = kept.get(look);
		if (!first) {
			kept.set(look, notebook);
			continue;
		}
		const inside = everything().filter((note) => note.notebookId === notebook.id);
		if (!(await changeNotes(inside.map((note) => note.id), () => ({ notebookId: first.id })))) return;
		change({ notebooks: library.get().notebooks.filter((each) => each.id !== notebook.id) });
		await keep(repository.deleteNotebook(notebook.id));
	}
}

export const pinNotes = (ids: string[], pinned: boolean) => void changeNotes(ids, () => ({ pinned }));

/** Whether a note opens to read: its own choice, or else the setting. */
export const isReadOnly = (note: Note, byDefault: boolean) => note.readOnly ?? byDefault;

/** A choice that is the same as the setting is none: the note goes on following it. */
export const setReadOnly = (id: string, readOnly: boolean) =>
	void changeNotes([id], () => ({ readOnly: readOnly === settings.get().readOnly ? undefined : readOnly }));

/** A conflict copy is a note like any other from now on. */
export const keepCopy = (id: string) => void changeNotes([id], () => ({ conflictOf: undefined }));

export const moveNotes = (ids: string[], notebookId: string) => void changeNotes(ids, () => ({ notebookId }));

/** Into "recently deleted"; the message that says so can bring them back at once. */
export async function deleteNotes(ids: string[]) {
	if (!(await changeNotes(ids, () => ({ deletedAt: Date.now() })))) return;
	toast(ids.length > 1 ? `已删除 ${ids.length} 篇笔记` : "已删除笔记", {
		label: "撤销",
		run: () => restoreNotes(ids),
	});
}

export function restoreNotes(ids: string[]) {
	const { notebooks } = library.get();
	const homes = new Set(notebooks.map((each) => each.id));
	void changeNotes(ids, (note) => ({
		deletedAt: undefined,
		// Its notebook may be gone.
		notebookId: homes.has(note.notebookId) ? note.notebookId : notebooks[0].id,
	}));
}

/** The versions first: should the app end in between, the note is still there to delete. */
async function erase(ids: string[]) {
	await forgetVersions(ids);
	await repository.deleteNotes(ids);
}

/** For good. */
export function eraseNotes(ids: string[]) {
	const gone = new Set(ids);
	change(sorted(everything().filter((note) => !gone.has(note.id))));
	return keep(erase(ids));
}
