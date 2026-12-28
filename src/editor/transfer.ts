import { createAgent } from "@yumg/yueagent";
import { type Block, createTranslator, type FolioPlugin } from "@yumg/yueditor/react";
import {
	type Archive,
	ArchiveError,
	createTransfer,
	type DocumentSource,
	type FoundPart,
	type ImportMode,
	type OwnPart,
	type PartInfo,
	readArchive,
	TEXT,
	VERSIONS,
} from "@yumg/yueditor/transfer";
import {
	eraseNotes,
	findAny,
	findNotebook,
	getLibrary,
	receiveNote,
	removeHere,
	type SyncedNote,
	takeNotebooks,
	tidy,
} from "../data/library";
import { deleteReminder, type Reminder, reminders, saveReminder } from "../data/reminders";
import { repository } from "../data/repository";
import { portableSettings, settings, takeSettings } from "../data/settings";
import { everySticker, loadStickers, placeStickers } from "../data/stickers";
import type { Note, Notebook, NoteDocument, Sticker, StickerPack } from "../data/types";
import { platform } from "../platform";
import { addRecords, removeRecords } from "./records";
import { keepsAgain, storage } from "./storage";
import { sure } from "./syncNotes";
import { keepVersion, versionStoreOf } from "./versions";

/**
 * All there is, into one file and back. What a file looks like and how two
 * states become one is the editor's (`createTransfer`); here is what this app
 * has besides the text: notebooks, stickers, records, reminders, settings.
 * See docs/transfer.md.
 */

export { type Archive, type FoundPart, type ImportMode, type PartInfo, readArchive, TEXT };

/* These are in files: they stay. */
const RECORDS = "yuwanglu/records";
const STICKERS = "yuwanglu/stickers";
const REMINDERS = "yuwanglu/reminders";
const SETTINGS = "yuwanglu/settings";
/** Go with the notes, and with the stickers: nobody is asked about them. */
const ABOUT_NOTES = "yuwanglu/notes";
const PACKS = "yuwanglu/packs";
const HIDDEN = new Map([
	[TEXT, ABOUT_NOTES],
	[STICKERS, PACKS],
]);

/** What is in a part, for who chooses. */
const WHAT: Record<string, string> = {
	[TEXT]: "文字、待办、图片、附件和画板，还有所在的本子、日期、置顶这些",
	[VERSIONS]: "每篇笔记以前的样子",
	[RECORDS]: "接受、拒绝过的每一处修改",
	[STICKERS]: "“我的贴纸”里的，连同分的包",
	[REMINDERS]: "自己定的提醒，待办上的时间跟着笔记",
	[SETTINGS]: "外观、写作、启动这些选项，不含同步的服务器和密钥",
	"agent/marks": "写在字上、想让它怎么改的话",
	"agent/talks": "每篇笔记里和它说过的话",
	"agent/memory": "你写的说明，和它记住的事",
	"agent/skills": "加进来的技能",
	"agent/options": "它的选项，和接上的外部工具",
	"agent/spent": "用了多少，花了多少",
	"agent/keys": "能直接花你的钱，要设密码才能导出",
};
export const whatIsIn = (id: string) => WHAT[id];
/** Tell the assistant what to do, also when somebody else wrote them. */
export const TELLS = ["agent/memory", "agent/skills", "agent/options"];
export const isAssistants = (id: string) => id.startsWith("agent/");

const own: FolioPlugin = {
	name: "yuwanglu",
	data: [
		{ id: RECORDS, title: "修改记录", records: [{ name: RECORDS }] },
		{ id: STICKERS, title: "贴纸", records: [{ name: STICKERS }] },
		{ id: REMINDERS, title: "提醒", records: [{ name: REMINDERS }] },
	],
};
let known: { plugins: FolioPlugin[]; t: (key: string) => string } | null = null;
/** Also with the assistant switched off: what it keeps is there all the same. */
function names() {
	if (known) return known;
	const plugins = [own, createAgent({}) as unknown as FolioPlugin];
	const messages = { transfer: { text: "笔记" }, agent: { data: { options: "设置和外部工具" } } };
	known = { plugins, t: createTranslator({ locale: "zh", messages, plugins }) };
	return known;
}

/* --------------------------------- checks -------------------------------- */

type Facts = Record<string, unknown>;
const facts = (value: unknown): Facts => (value && typeof value === "object" && !Array.isArray(value) ? (value as Facts) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown) => (typeof value === "string" ? value : undefined);
const time = (value: unknown) => (typeof value === "number" && value > 0 ? Math.min(value, Date.now()) : undefined);
const flag = (value: unknown) => (value === true ? true : undefined);

function notebookOf(value: unknown): Notebook[] {
	const { id, name, emoji, color, createdAt, noTodos } = facts(value);
	if (!text(id) || !text(name)?.trim()) return [];
	return [
		{
			id: id as string,
			name: name as string,
			emoji: text(emoji),
			color: text(color),
			createdAt: time(createdAt) ?? Date.now(),
			noTodos: flag(noTodos),
		},
	];
}
function packOf(value: unknown): StickerPack[] {
	const { id, name, order, stickers } = facts(value);
	if (!text(id) || !text(name)) return [];
	return [{ id: id as string, name: name as string, order: Number(order) || 0, stickers: list(stickers).filter((each) => text(each)) as string[] }];
}

/* ------------------------------- the records ------------------------------ */

type StoredRecord = Archive["records"][number];
const isOwn = ({ name }: StoredRecord) => name.startsWith("yuwanglu/");
const idOf = ({ name, doc, key }: StoredRecord) => JSON.stringify([name, doc, key]);

function toBase64(bytes: ArrayBuffer) {
	const all = new Uint8Array(bytes);
	let out = "";
	// More at once are too many arguments.
	for (let i = 0; i < all.length; i += 0x8000) out += String.fromCharCode(...all.subarray(i, i + 0x8000));
	return btoa(out);
}
function stickerOf(id: string, value: unknown): Sticker | null {
	const { name, type, createdAt, data } = facts(value);
	if (!text(data) || !text(type)?.startsWith("image/")) return null;
	try {
		const bytes = Uint8Array.from(atob(data as string), (each) => each.charCodeAt(0)).buffer;
		return { id, name: text(name) ?? "", type: type as string, bytes, createdAt: time(createdAt) ?? Date.now() };
	} catch {
		return null;
	}
}
function reminderOf(value: unknown): Omit<Reminder, "id" | "createdAt"> | null {
	const { text: words, detail, time: at, day, weekdays, noteId, off } = facts(value);
	if (typeof words !== "string" || !/^\d\d:\d\d$/.test(text(at) ?? "")) return null;
	return {
		text: words,
		detail: text(detail),
		time: at as string,
		day: /^\d{4}-\d\d-\d\d$/.test(text(day) ?? "") ? (day as string) : undefined,
		weekdays: Array.isArray(weekdays) ? weekdays.filter((each) => Number.isInteger(each) && each >= 0 && each < 7) : undefined,
		noteId: text(noteId),
		off: flag(off),
	};
}

/**
 * What the app keeps in places of its own, as if it were in the editor's storage.
 * `later`: when a sticker or a reminder was changed is not known, so of two
 * that differ the one here counts.
 */
async function ownRecords(later = 0): Promise<StoredRecord[]> {
	const found: StoredRecord[] = [];
	for (const { id: doc } of await repository.loadRecordTimes())
		for (const value of (await repository.readRecords(doc)) ?? []) {
			const { id, at } = facts(value);
			if (text(id)) found.push({ name: RECORDS, doc, key: id as string, at: time(at) ?? 0, value });
		}
	await loadStickers();
	for (const { id: key, name, type, createdAt, bytes } of everySticker().stickers)
		found.push({ name: STICKERS, doc: "", key, at: createdAt + later, value: { name, type, createdAt, data: toBase64(bytes) } });
	for (const { id: key, createdAt, ...value } of reminders.get())
		found.push({ name: REMINDERS, doc: "", key, at: createdAt + later, value: { ...value, createdAt } });
	// As it is in a file: without what is undefined.
	return JSON.parse(JSON.stringify(found));
}

async function takeOwn(records: readonly StoredRecord[], packs: StickerPack[]) {
	const notes = new Map<string, StoredRecord[]>();
	for (const record of records) if (record.name === RECORDS) notes.set(record.doc, [...(notes.get(record.doc) ?? []), record]);
	for (const [noteId, all] of notes) {
		const gone = all.filter(({ value }) => value === null).map(({ key }) => key);
		const more = all.flatMap(({ key, value }) => (facts(value).change ? [{ ...facts(value), id: key }] : []));
		if (gone.length) await sure(removeRecords(noteId, gone));
		if (more.length) await sure(addRecords(noteId, more as Parameters<typeof addRecords>[1]));
	}
	const stickers = records.filter(({ name }) => name === STICKERS);
	if (stickers.length)
		await sure(
			placeStickers(
				stickers.flatMap(({ key, value }) => (value === null ? [] : (stickerOf(key, value) ?? []))),
				packs,
				stickers.filter(({ value }) => value === null).map(({ key }) => key),
			),
		);
	for (const { name, key, value } of records) {
		if (name !== REMINDERS) continue;
		const next = value === null ? null : reminderOf(value);
		if (next) saveReminder(next, { ...next, id: key, createdAt: time(facts(value).createdAt) ?? Date.now() });
		else if (value === null) deleteReminder(key);
	}
}

/** The editor's storage with the app's own things in it. `packs`: where stickers go. */
function wholeStorage(packs: StickerPack[] = [], later = 0): typeof storage {
	const records = async () => [...(await storage.records({ secrets: true })), ...(await ownRecords(later))];
	return {
		...storage,
		records,
		async merge(all) {
			const mine = all.filter(isOwn);
			const before = new Map((mine.length ? await ownRecords() : []).map((record) => [idOf(record), record.value]));
			const places = [...everySticker().packs, ...packs];
			try {
				await takeOwn(mine, places);
				await storage.merge(all.filter((record) => !isOwn(record)));
			} catch (error) {
				// All or nothing: the editor only knows that this failed.
				await takeOwn(
					mine.map((record) => ({ ...record, value: before.get(idOf(record)) ?? null })),
					places,
				).catch(console.error);
				throw error;
			}
			return [...all];
		},
	};
}

/* -------------------------------- the notes ------------------------------- */

const settingsPart: OwnPart = {
	id: SETTINGS,
	title: "设置",
	read: async () => portableSettings(),
	write: async (value) => takeSettings(value),
};
const alive = (id: string) => {
	const note = findAny(id);
	return note && !note.deletedAt ? note : undefined;
};
const readNote = async (id: string) => (alive(id) ? ((await repository.readDocument(id)) as Block[] | null) : null);

const versionsOf = async (id: string) => ({ store: versionStoreOf(id), docId: id });

/* --------------------------------- export --------------------------------- */

const outgoing = () => {
	const about: OwnPart = {
		id: ABOUT_NOTES,
		title: ABOUT_NOTES,
		read: async () => ({
			notebooks: getLibrary().notebooks,
			notes: Object.fromEntries(
				getLibrary().notes.map(
					({ id, notebookId, createdAt, updatedAt, pinned, readOnly, hideDone, noTodos, inbox, conflictOf }) => [
						id,
						{ notebookId, createdAt, updatedAt, pinned, readOnly, hideDone, noTodos, inbox, conflictOf } satisfies SyncedNote,
					],
				),
			),
		}),
		write: async () => {},
	};
	const packs: OwnPart = {
		id: PACKS,
		title: PACKS,
		read: async () => {
			await loadStickers();
			return everySticker().packs;
		},
		write: async () => {},
	};
	const documents: DocumentSource = {
		list: async () => getLibrary().notes.map(({ id, title }) => ({ id, title })),
		read: readNote,
		write: async () => {},
		remove: async () => {},
		versions: versionsOf,
	};
	const all = wholeStorage();
	const here: typeof storage = {
		...all,
		// Without what goes with notes in "recently deleted": those are not in the file.
		records: async () => (await all.records()).filter(({ doc }) => !doc || alive(doc)),
	};
	return createTransfer({ storage: here, documents, own: [settingsPart, about, packs], ...names() });
};

/** What there is to export. */
export async function listData(): Promise<PartInfo[]> {
	const { parts } = await outgoing().list();
	return parts.filter(({ id }) => id !== ABOUT_NOTES && id !== PACKS);
}

export async function packData(parts: string[], password?: string): Promise<File> {
	const also = parts.flatMap((id) => HIDDEN.get(id) ?? []);
	const blob = await outgoing().pack({ parts: [...parts, ...also], password: password || undefined });
	const now = new Date();
	const two = (n: number) => String(n).padStart(2, "0");
	const name = `鱼忘-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
	return new File([blob], name, { type: "application/json" });
}

/* --------------------------------- import --------------------------------- */

export type Choice = Record<string, ImportMode | "skip">;
export interface Done {
	/** Puts it back. How many notes stayed, as they were written in since. */
	undo(): Promise<number>;
}
/** The last import: it can be taken back until the app is closed. */
export let lastImport: Done | null = null;

/** What is in a file, and what to do with it. */
export function openData(archive: Archive) {
	const about = facts(archive.own[ABOUT_NOTES]);
	const notebooks = list(about.notebooks).flatMap(notebookOf);
	const packs = list(archive.own[PACKS]).flatMap(packOf);
	// Nothing rings there, and there is no page to see them on.
	const usable = platform.notifier ? archive : { ...archive, records: archive.records.filter(({ name }) => name !== REMINDERS) };

	const aboutNote = (id: string): SyncedNote => {
		const said = facts(facts(about.notes)[id]);
		const all = getLibrary().notebooks;
		const home = findNotebook(text(said.notebookId)) ?? findNotebook(settings.get().defaultNotebook) ?? all[0];
		const createdAt = time(said.createdAt) ?? (archive.at || Date.now());
		return {
			notebookId: home.id,
			createdAt,
			updatedAt: time(said.updatedAt) ?? createdAt,
			pinned: flag(said.pinned),
			readOnly: typeof said.readOnly === "boolean" ? said.readOnly : undefined,
			hideDone: flag(said.hideDone),
			noTodos: flag(said.noTodos),
			inbox: flag(said.inbox),
			conflictOf: text(said.conflictOf),
		};
	};

	/** How each note was before, and the time it has got. */
	const before = new Map<string, { note?: Note; document: NoteDocument | null; at: number }>();
	let left = 0;
	async function putBack(id: string) {
		const was = before.get(id);
		const now = findAny(id);
		before.delete(id);
		if (!was || !now) return;
		// Written in since: that is not to be lost.
		if (now.updatedAt !== was.at) {
			left++;
			return;
		}
		await sure(was.note ? receiveNote(id, was.note, was.document ?? undefined) : eraseNotes([id]));
	}
	const documents: DocumentSource = {
		list: async () => [],
		read: readNote,
		async write(id, blocks) {
			// Each is written once: the second time it is taken back.
			if (before.has(id)) return putBack(id);
			const note = findAny(id);
			const document = note ? await repository.readDocument(id) : null;
			if (note && document) await keepVersion(id, document as Block[]);
			const next = aboutNote(id);
			keepsAgain(id);
			before.set(id, { note, document, at: next.updatedAt });
			await sure(receiveNote(id, next, blocks as NoteDocument));
		},
		remove: putBack,
		versions: versionsOf,
	};
	const transfer = createTransfer({ storage: wholeStorage(packs, 1), documents, own: [settingsPart], ...names() });

	/** Nothing of a note that is not here, and does not come. */
	const placesOf = (takesNotes: boolean) => {
		const coming = new Set(takesNotes ? usable.documents.filter(({ blocks }) => blocks).map(({ id }) => id) : []);
		const all = new Set([...usable.documents.map(({ id }) => id), ...usable.records.map(({ doc }) => doc)]);
		return Object.fromEntries([...all].flatMap((id) => (!id || alive(id) || coming.has(id) ? [] : [[id, null]])));
	};
	return {
		at: archive.at,
		skipped: archive.skipped,
		/** Notebooks that are not here yet. */
		newNotebooks: () => {
			const here = getLibrary().notebooks;
			return notebooks.filter(({ id, name }) => !findNotebook(id) && !here.some((each) => each.name === name)).length;
		},
		inspect: async (takesNotes: boolean): Promise<FoundPart[]> => (await transfer.inspect(usable, placesOf(takesNotes))).parts,
		async take(choice: Choice): Promise<void> {
			const parts = Object.fromEntries(
				Object.entries(choice).filter((each): each is [string, ImportMode] => each[1] !== "skip"),
			);
			await loadStickers();
			before.clear();
			const places = placesOf(TEXT in parts);
			const added = TEXT in parts ? await takeNotebooks(notebooks) : [];
			const withoutThem = async () => {
				const used = new Set([...getLibrary().notes, ...getLibrary().deleted].map(({ notebookId }) => notebookId));
				const empty = added.filter((id) => !used.has(id));
				if (empty.length) await sure(removeHere(empty));
				tidy();
			};
			try {
				const { undo } = await transfer.unpack(usable, { parts, documents: places });
				const done: Done = {
					async undo() {
						left = 0;
						await undo();
						await withoutThem();
						if (lastImport === done) lastImport = null;
						return left;
					},
				};
				lastImport = done;
			} catch (error) {
				await withoutThem();
				throw error;
			}
		},
	};
}
export type OpenedData = ReturnType<typeof openData>;

/** For people. */
const PROBLEMS: Record<ArchiveError["code"], string> = {
	format: "这不是导出的数据文件，或者已经坏了。",
	newer: "这是更新的版本导出的，先更新这台设备上的 app。",
	locked: "这个文件设了密码。",
	password: "密码不对，或者文件被改过。",
	unsealed: "选了密钥，要设密码才能导出。",
	insecure: "这个页面不是用 https 打开的，浏览器不让加密和解密。",
};
export const isLocked = (error: unknown) => error instanceof ArchiveError && error.code === "locked";
export function problemOf(error: unknown) {
	if (error instanceof ArchiveError) return PROBLEMS[error.code];
	console.error(error);
	return "没有成功，原来的内容没有变。";
}
