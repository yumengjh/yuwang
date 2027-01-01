import { toast } from "@yumg/float-glass/react";
import { summarize } from "../editor/document";
import { keyOf, makeThumb, type Picture } from "../editor/thumb";
import { forgetRecords } from "../editor/records";
import { takeBackErased } from "../editor/pages";
import { forgetKept } from "../editor/storage";
import { forgetVersions } from "../editor/versions";
import { daysLeft } from "./dates";
import { repository } from "./repository";
import { type OwnSettings, settings } from "./settings";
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
export const onLibrary = library.subscribe;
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
/** Something that is no note was changed in another tab. */
export const onRemoteChange = () => written();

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
onOtherTab(({ noteId, stickers, versions, shares, records, requests, kept }) => {
	if (stickers || versions || shares || records || requests || kept || library.get().status !== "ready") return;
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
		const timed = localStorage.getItem(TIMED);
		const tabled = localStorage.getItem(TABLED);
		void completeNotes(
			notes.filter(
				(note) => (!tabled || isIncomplete(note) || (!timed && note.has?.includes("todo"))) && !old.includes(note.id),
			),
		).then(() => {
			localStorage.setItem(TIMED, "1");
			localStorage.setItem(TABLED, "1");
		});
	} catch (error) {
		console.error(error);
		change({ status: "failed" });
	}
}

/** From before the search, or before the page of all to-dos. */
const isIncomplete = (note: Note) => note.text === undefined || Boolean(note.has?.includes("todo") && !note.tasks);

/**
 * Set once all to-dos were read for their times: they may have come from another
 * device while this one had an older version, which did not know of them.
 */
const TIMED = "yuwanglu:timed";
/** The same for timetables. Those versions did not know the block at all, so that every note is read. */
const TABLED = "yuwanglu:tabled";

/** Such notes get their text, to-dos and picture, a few at a time. */
async function completeNotes(notes: Note[]) {
	for (let i = 0; i < notes.length; i += 20) {
		const found = new Map<string, Partial<Note>>();
		const before = new Map<string, Note | undefined>();
		for (const { id } of notes.slice(i, i + 20)) {
			before.set(id, findAny(id));
			try {
				const document = await repository.readDocument(id);
				const summary = document && summarize(document);
				if (!summary) {
					found.set(id, { text: "", has: [] });
					continue;
				}
				const { text, has, tasks, tables, picture } = summary;
				const key = picture && keyOf(picture);
				found.set(id, {
					text,
					has,
					tasks,
					tables,
					...(picture && key !== findAny(id)?.thumbOf ? { thumb: await makeThumb(picture), thumbOf: key } : {}),
				});
			} catch (error) {
				console.error(error);
			}
		}
		// One that was written in the meantime has them already.
		await changeNotes(
			[...found.keys()].filter((id) => before.get(id) && findAny(id)?.updatedAt === before.get(id)?.updatedAt),
			(note) => found.get(note.id) ?? {},
		);
	}
}

/* ------------------------------ notebooks ------------------------------ */

/** Notebooks that became one with another: which one, by the id of the one that is gone. */
const JOINED = "yuwanglu:joined";
function joined(): Record<string, string> {
	try {
		return JSON.parse(localStorage.getItem(JOINED) ?? "{}");
	} catch {
		return {};
	}
}
function rememberJoined(into: Map<string, string>) {
	if (!into.size) return;
	try {
		localStorage.setItem(JOINED, JSON.stringify({ ...joined(), ...Object.fromEntries(into) }));
	} catch {
		// Private mode or a full disk: what still names the old one goes to the first.
	}
}

/** The notebook with this id, or the one it became. */
export function findNotebook(id: string | null | undefined) {
	const { notebooks } = library.get();
	const here = notebooks.find((each) => each.id === id);
	if (here || !id) return here;
	const into = joined();
	const seen = new Set<string>();
	for (let next = into[id]; next && !seen.has(next); next = into[next]) {
		seen.add(next);
		const found = notebooks.find((each) => each.id === next);
		if (found) return found;
	}
}
const homeOf = (id: string) => (findNotebook(id) ?? library.get().notebooks[0])?.id ?? id;

export function addNotebook(name: string, emoji: string) {
	const notebook: Notebook = { id: newId(), name, emoji, createdAt: Date.now() };
	change({ notebooks: [...library.get().notebooks, notebook] });
	void keep(repository.putNotebook(notebook));
	return notebook;
}

export function updateNotebook(id: string, part: Partial<Pick<Notebook, "name" | "emoji" | "noTodos">>) {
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

/** `tasks` and `tables` are always said, also that there are none: they take the place of those there were. */
export type Summary = Pick<Note, "title" | "preview" | "text" | "has"> & { tasks: Note["tasks"]; tables: Note["tables"]; picture?: Picture };

/** Of a note without any text. */
const NOTHING: Summary = { title: "新笔记", preview: "", text: "", has: [], tasks: undefined, tables: undefined };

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
export function saveNote(
	id: string,
	notebookId: string,
	document: NoteDocument,
	summary: Summary | null,
	here: boolean,
	isNew: Pick<Note, "inbox"> = {},
) {
	const now = Date.now();
	const old = findAny(id);
	return writeNote(
		old
			? { ...old, updatedAt: here ? now : old.updatedAt }
			: { id, notebookId: homeOf(notebookId), createdAt: now, updatedAt: now, ...isNew },
		document,
		summary,
	);
}

/* ---------------------------- from elsewhere ---------------------------- */

/** What devices tell each other about a note. All the rest is made from its text. */
export type SyncedNote = Pick<
	Note,
	"notebookId" | "createdAt" | "updatedAt" | "pinned" | "readOnly" | "font" | "headingWeight" | "hideDone" | "noTodos" | "inbox" | "conflictOf" | "deletedAt"
> &
	OwnSettings;

/** Add or replace a note; its text only if that changed too. */
export async function receiveNote(id: string, synced: SyncedNote, document?: NoteDocument) {
	const old = findAny(id);
	const { title, preview, text, has, tasks, tables } = old ?? NOTHING;
	const note: Note = { title, preview, text, has, tasks, tables, thumb: old?.thumb, thumbOf: old?.thumbOf, ...synced, id };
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

/**
 * Those of a file that are not here. One of the same name takes the notes of
 * both. Tells which ones were added.
 */
export async function takeNotebooks(notebooks: Notebook[]) {
	const into = new Map<string, string>();
	const added: string[] = [];
	for (const notebook of notebooks) {
		if (findNotebook(notebook.id)) continue;
		const same = library.get().notebooks.find((each) => each.name === notebook.name);
		if (same) into.set(notebook.id, same.id);
		else if (await receiveNotebook(notebook)) added.push(notebook.id);
	}
	rememberJoined(into);
	return added;
}

/** Removed on another device; notes that still are in a notebook are seen to by `tidy`. */
export async function removeHere(ids: string[]) {
	const gone = new Set(ids);
	const { notebooks } = library.get();
	const notes = everything().filter((note) => gone.has(note.id));
	const left = notebooks.filter((each) => !gone.has(each.id));
	const into = new Map<string, string>();
	for (const { id, name } of notebooks) {
		const same = gone.has(id) && left.find((each) => each.name === name);
		if (same) into.set(id, same.id);
	}
	rememberJoined(into);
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
	if (lost.length) void changeNotes(lost, (note) => ({ notebookId: homeOf(note.notebookId) }));
}

/**
 * Two devices may each make a notebook of the same name, and all make the first
 * ones: they become one, as the app has no two of a name. The oldest stays, the
 * same on every device, and takes the notes of the others.
 */
export function joinNotebooks() {
	const kept = new Map<string, Notebook>();
	const into = new Map<string, string>();
	for (const notebook of [...library.get().notebooks].sort(byAge)) {
		const first = kept.get(notebook.name);
		if (first) into.set(notebook.id, first.id);
		else kept.set(notebook.name, notebook);
	}
	if (!into.size) return;
	rememberJoined(into);
	const inside = everything().filter((note) => into.has(note.notebookId));
	// In the lists all at once: the sync never sees half of it. In the store the notes first.
	const moved = changeNotes(
		inside.map((note) => note.id),
		(note) => ({ notebookId: into.get(note.notebookId) }),
	);
	change({ notebooks: [...kept.values()] });
	void moved.then((safe) => {
		if (safe) for (const id of into.keys()) void keep(repository.deleteNotebook(id));
	});
}

export const pinNotes = (ids: string[], pinned: boolean) => void changeNotes(ids, () => ({ pinned }));

/** Whether a note opens to read: its own choice, or else the setting. */
export const isReadOnly = (note: Note, byDefault: boolean) => note.readOnly ?? byDefault;

/** A choice that is the same as the setting is none: the note goes on following it. */
export const setReadOnly = (id: string, readOnly: boolean) =>
	void changeNotes([id], () => ({ readOnly: readOnly === settings.get().readOnly ? undefined : readOnly }));

/** The font of a note; none: the one of the setting, also when that changes. */
export const setFont = (id: string, font?: string) => void changeNotes([id], () => ({ font }));

/** The same for how heavy its headings are. */
export const setHeadingWeight = (id: string, headingWeight?: number) => void changeNotes([id], () => ({ headingWeight }));
/** What else it has of its own; undefined: as the settings say. */
export const setOwn = (id: string, own: OwnSettings) => void changeNotes([id], () => own);

/** Put the finished to-dos of a note away, or show them. */
export const hideDone = (id: string, hide: boolean) => void changeNotes([id], () => ({ hideDone: hide || undefined }));

/** Leave its to-dos out of the page of all to-dos. */
export const leaveTodosOut = (id: string, out: boolean) => void changeNotes([id], () => ({ noTodos: out || undefined }));

/** A conflict copy is a note like any other from now on. */
export const keepCopy = (id: string) => void changeNotes([id], () => ({ conflictOf: undefined }));

export const moveNotes = (ids: string[], notebookId: string) =>
	void changeNotes(ids, () => ({ notebookId: homeOf(notebookId) }));

/** Into "recently deleted"; says whether that is kept. */
export const trashNotes = (ids: string[]) => changeNotes(ids, () => ({ deletedAt: Date.now() }));

/** The message that says so can bring them back at once. */
export async function deleteNotes(ids: string[]) {
	if (!(await trashNotes(ids))) return;
	toast(ids.length > 1 ? `已删除 ${ids.length} 篇笔记` : "已删除笔记", {
		label: "撤销",
		run: () => restoreNotes(ids),
	});
}

export function restoreNotes(ids: string[]) {
	// Its notebook may be gone.
	void changeNotes(ids, (note) => ({ deletedAt: undefined, notebookId: homeOf(note.notebookId) }));
}

/** The versions, the records and what plugins keep first: should the app end in between, the note is still there to delete. */
async function erase(ids: string[]) {
	await forgetVersions(ids);
	await forgetRecords(ids);
	await forgetKept(ids);
	await repository.deleteNotes(ids);
	// Without waiting: the server may be out of reach, and the note is gone here.
	void takeBackErased(ids).then((left) => {
		if (left) toast("删掉的笔记还公开着：没连上服务器。请到设置 → 同步 → 公开的笔记里撤回");
	});
}

/** For good. */
export function eraseNotes(ids: string[]) {
	const gone = new Set(ids);
	change(sorted(everything().filter((note) => !gone.has(note.id))));
	return keep(erase(ids));
}
