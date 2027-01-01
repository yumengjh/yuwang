import type { FolioAPI } from "@yumg/yueditor/react";
import { type Block, createLibrarySync, type LibraryHost, type LibrarySyncOptions } from "@yumg/yueditor/sync";
import {
	findAny,
	getLibrary,
	newId,
	receiveNote,
	receiveNotebook,
	removeHere,
	type SyncedNote,
	saveCopy,
} from "../data/library";
import { repository } from "../data/repository";
import { ownOf } from "../data/settings";
import type { Notebook, NoteDocument } from "../data/types";

/** The page of an open note. */
export interface OpenNote {
	/** Save what is written there; false when that failed. */
	save(): Promise<boolean>;
	/** Its editor, once it is there: the note is changed through it, or it would write the old text back. */
	editor(): FolioAPI | null;
}
export const openNotes = new Map<string, OpenNote>();

/** Without what is not set. */
const filled = (props: object) => Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined));

export async function sure(saving: Promise<boolean> | undefined) {
	// Why not is on the screen already.
	if ((await saving) === false) throw new Error("Not saved");
}

/** The last copy of each note that was made here. */
const copies = new Map<string, { id: string; at: number }>();

/** One copy takes up all, as long as nobody has seen to it: in a note open on two devices there may be many. */
async function keepCopy(of: string, blocks: Block[], changed: Block[]) {
	const last = copies.get(of);
	const note = last && findAny(last.id);
	const same = note?.conflictOf === of && !note.deletedAt && note.updatedAt === last?.at && !openNotes.has(note.id);
	const before = same ? await repository.readDocument(note.id) : null;
	const document = before ? [...before, ...changed.map((block) => ({ ...block, id: newId() }))] : blocks;
	const copy = await saveCopy(of, document as NoteDocument, before ? note?.id : undefined);
	if (!copy) throw new Error("Not saved");
	copies.set(of, copy);
}

const host: LibraryHost = {
	items() {
		const { notebooks, notes, deleted } = getLibrary();
		return [
			...notebooks.map(({ id, ...props }) => ({ id, type: "notebook", props: filled(props) })),
			...[...notes, ...deleted].map(
				({ id, notebookId, createdAt, updatedAt, pinned, readOnly, font, headingWeight, hideDone, noTodos, inbox, conflictOf, deletedAt, ...rest }) => ({
					id,
					type: "note",
					props: filled({
						notebookId,
						createdAt,
						updatedAt,
						pinned,
						readOnly,
						font,
						headingWeight,
						...ownOf(rest),
						hideDone,
						noTodos,
						inbox,
						conflictOf,
						deletedAt,
					} satisfies SyncedNote),
					version: updatedAt,
				}),
			),
		];
	},
	put: ({ id, type, props }, blocks) =>
		sure(
			type === "notebook"
				? receiveNotebook({ id, ...props } as Notebook)
				: receiveNote(id, props as SyncedNote, blocks),
		),
	remove: (ids) => sure(removeHere(ids)),
	read: async (id) => (await repository.readDocument(id)) as Block[] | null,
	save: (id) => sure(openNotes.get(id)?.save()),
	conflict: keepCopy,
};

export const createNoteSync = (options: Omit<LibrarySyncOptions, "host">) => createLibrarySync({ ...options, host });
