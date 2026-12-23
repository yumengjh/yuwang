import { summarize } from "../editor/document";
import { keyOf, makeThumb, type Picture } from "../editor/thumb";
import { toast } from "../ui/Toast";
import { indexedDBRepository } from "./indexeddb";
import { createStore } from "./store";
import { daysLeft } from "./dates";
import type { Note, Notebook, NotebookColor, NoteDocument, Repository } from "./types";

/** The one place that decides where notes are kept. */
const repository: Repository = indexedDBRepository;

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
export const newId = () => crypto.getRandomValues(new Uint32Array(3)).reduce((id, n) => id + n.toString(36), "");

const change = (part: Partial<Library>) => library.set({ ...library.get(), ...part });
const byAge = (a: Notebook, b: Notebook) => a.createdAt - b.createdAt;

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

/** Lists change at once; a write that fails is said, never swallowed. */
async function keep(writing: Promise<void>) {
	try {
		await writing;
		return true;
	} catch (error) {
		console.error(error);
		toast("没有保存成功，请检查手机的剩余空间");
		return false;
	}
}

export async function loadLibrary() {
	try {
		const { notebooks, notes } = await repository.load();
		if (!notebooks.length) {
			const now = Date.now();
			const first: [string, NotebookColor][] = [
				["随手记", "blue"],
				["工作", "purple"],
				["生活", "green"],
			];
			first.forEach(([name, color], i) => {
				notebooks.push({ id: newId(), name, color, createdAt: now + i });
			});
			await Promise.all(notebooks.map((each) => repository.putNotebook(each)));
		}
		const old = notes.filter((note) => note.deletedAt && daysLeft(note.deletedAt) <= 0).map((note) => note.id);
		library.set({
			status: "ready",
			notebooks: notebooks.sort(byAge),
			...sorted(notes.filter((note) => !old.includes(note.id))),
		});
		if (old.length) void repository.deleteNotes(old).catch(console.error);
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

export function addNotebook(name: string, color: NotebookColor) {
	const notebook: Notebook = { id: newId(), name, color, createdAt: Date.now() };
	change({ notebooks: [...library.get().notebooks, notebook] });
	void keep(repository.putNotebook(notebook));
	return notebook;
}

export function updateNotebook(id: string, part: Pick<Notebook, "name" | "color">) {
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

export const findNote = (id: string) => library.get().notes.find((note) => note.id === id);
const findAny = (id: string) => everything().find((note) => note.id === id);
export const readDocument = (id: string) => repository.readDocument(id);

export type Summary = Pick<Note, "title" | "preview" | "text" | "has"> & { picture?: Picture };

/** Writes a note's text; the first time, this adds the note. */
export async function saveNote(id: string, notebookId: string, document: NoteDocument, summary: Summary) {
	const now = Date.now();
	const { picture, ...lines } = summary;
	const old = findNote(id);
	const note: Note = old
		? { ...old, ...lines, updatedAt: now }
		: { id, notebookId, ...lines, createdAt: now, updatedAt: now };
	const key = picture && keyOf(picture);
	if (!picture) {
		note.thumb = undefined;
		note.thumbOf = undefined;
	}
	const { notes } = library.get();
	change({ notes: old ? notes.map((each) => (each.id === id ? note : each)) : [...notes, note] });
	await keep(repository.putNote(note, document));
	if (!picture || key === note.thumbOf) return;
	const thumb = await makeThumb(picture);
	void changeNotes([id], () => ({ thumb, thumbOf: key }));
}

export const pinNotes = (ids: string[], pinned: boolean) => void changeNotes(ids, () => ({ pinned }));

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

/** For good. */
export function eraseNotes(ids: string[]) {
	const gone = new Set(ids);
	change(sorted(everything().filter((note) => !gone.has(note.id))));
	return keep(repository.deleteNotes(ids));
}
