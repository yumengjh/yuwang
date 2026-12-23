import { toast } from "../ui/Toast";
import { indexedDBRepository } from "./indexeddb";
import { createStore } from "./store";
import type { Note, Notebook, NotebookColor, NoteDocument, Repository } from "./types";

/** The one place that decides where notes are kept. */
const repository: Repository = indexedDBRepository;

interface Library {
	status: "loading" | "ready" | "failed";
	notebooks: Notebook[];
	notes: Note[];
}

const library = createStore<Library>({ status: "loading", notebooks: [], notes: [] });
export const useLibrary = library.use;
export const newId = () => crypto.getRandomValues(new Uint32Array(3)).reduce((id, n) => id + n.toString(36), "");

const change = (part: Partial<Library>) => library.set({ ...library.get(), ...part });
const byAge = (a: Notebook, b: Notebook) => a.createdAt - b.createdAt;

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
				["随手记", "orange"],
				["工作", "blue"],
				["生活", "green"],
			];
			first.forEach(([name, color], i) => {
				notebooks.push({ id: newId(), name, color, createdAt: now + i });
			});
			await Promise.all(notebooks.map((each) => repository.putNotebook(each)));
		}
		library.set({ status: "ready", notebooks: notebooks.sort(byAge), notes });
	} catch (error) {
		console.error(error);
		change({ status: "failed" });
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

/** Deletes a notebook and the notes in it. The last one stays: notes need a place. */
export function deleteNotebook(id: string) {
	const { notebooks, notes } = library.get();
	if (notebooks.length < 2) return;
	const inside = notes.filter((note) => note.notebookId === id).map((note) => note.id);
	change({
		notebooks: notebooks.filter((each) => each.id !== id),
		notes: notes.filter((note) => note.notebookId !== id),
	});
	void keep(repository.deleteNotebook(id, inside));
}

/* -------------------------------- notes -------------------------------- */

export const findNote = (id: string) => library.get().notes.find((note) => note.id === id);
export const readDocument = (id: string) => repository.readDocument(id);

/** Writes a note's text; the first time, this adds the note. */
export function saveNote(
	id: string,
	notebookId: string,
	document: NoteDocument,
	summary: Pick<Note, "title" | "preview">,
) {
	const now = Date.now();
	const old = findNote(id);
	const note: Note = old
		? { ...old, ...summary, updatedAt: now }
		: { id, notebookId, ...summary, createdAt: now, updatedAt: now };
	const { notes } = library.get();
	change({ notes: old ? notes.map((each) => (each.id === id ? note : each)) : [...notes, note] });
	return keep(repository.putNote(note, document));
}

export function moveNote(id: string, notebookId: string) {
	const old = findNote(id);
	if (!old || old.notebookId === notebookId) return;
	const note = { ...old, notebookId };
	change({ notes: library.get().notes.map((each) => (each.id === id ? note : each)) });
	void keep(repository.putNote(note));
}

/** Deletes a note; the message that says so can bring it back. */
export async function deleteNote(id: string, { silent = false } = {}) {
	const note = findNote(id);
	if (!note) return;
	change({ notes: library.get().notes.filter((each) => each.id !== id) });
	const document = silent ? null : await repository.readDocument(id).catch(() => null);
	if (!(await keep(repository.deleteNote(id))) || silent) return;
	toast("已删除笔记", {
		label: "撤销",
		run: () => {
			const { notebooks, notes } = library.get();
			const home = notebooks.some((each) => each.id === note.notebookId) ? note.notebookId : notebooks[0].id;
			const back = { ...note, notebookId: home };
			change({ notes: [...notes, back] });
			void keep(repository.putNote(back, document ?? []));
		},
	});
}
