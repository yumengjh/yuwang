import { settings } from "../data/settings";
import { createStore } from "../data/store";
import type { NoteDocument } from "../data/types";
import { explain } from "./sync";

/**
 * Notes that anybody may read who has the address. What the note has in it
 * goes to the server, which makes the page with the editor's own renderer. See
 * docs/public-notes.md.
 */

export interface PublicPage {
	id: string;
	/** The note's id. */
	note: string;
	title: string;
	/** What the page was made of, see `versionOf`. */
	version: string;
	/** Search engines may list it. */
	listed: boolean;
	/** Seconds since 1970. */
	made: number;
	changed: number;
}

export type PublicPages =
	| { state: "loading" }
	/** This server does not offer it. */
	| { state: "off" }
	| { state: "error"; message: string }
	| { state: "ready"; pages: PublicPage[] };

const store = createStore<PublicPages>({ state: "loading" });
export const usePublicPages = store.use;

const PATIENCE_MS = 15_000;
/** A file may be large, and the network slow. */
const FILE_PATIENCE_MS = 5 * 60_000;

class Refused extends Error {
	constructor(readonly status?: number) {
		super();
	}
}

async function ask(path: string, init: RequestInit = {}, patience = PATIENCE_MS): Promise<Response> {
	const { syncServer, syncKey } = settings.get();
	const response = await fetch(`${syncServer}/api/pages${path}`, {
		...init,
		headers: { authorization: `Bearer ${syncKey}` },
		signal: AbortSignal.timeout?.(patience),
	}).catch(() => {
		throw new Refused();
	});
	if (!response.ok) throw new Refused(response.status);
	return response;
}

const say = (error: unknown) => {
	const status = error instanceof Refused ? error.status : undefined;
	if (error instanceof Refused && !status) return "连不上服务器，请检查网络后再试";
	if (status === 404) return "这台服务器没有打开公开笔记";
	if (status === 413) return "这篇太大了，或者公开的已经太多";
	return explain(error);
};

let seenAt = "";
const pagesNow = () => {
	const now = store.get();
	return now.state === "ready" ? now.pages : [];
};

/** What is public, from the server: another device may have changed it. */
export async function loadPages() {
	const { syncServer, syncKey } = settings.get();
	// Those of another server are not to be seen any more.
	if (seenAt !== syncServer + syncKey) store.set({ state: "loading" });
	seenAt = syncServer + syncKey;
	if (!syncServer) return;
	try {
		store.set({ state: "ready", ...(await (await ask("")).json()) });
	} catch (error) {
		if (error instanceof Refused && error.status === 404) return store.set({ state: "off" });
		// What was seen before is better than nothing.
		if (store.get().state !== "ready") store.set({ state: "error", message: say(error) });
	}
}

export const addressOf = ({ id }: PublicPage) => `${settings.get().syncServer}/p/${id}/`;

/* ---------------------------------- page --------------------------------- */

type Bytes = Uint8Array<ArrayBuffer>;

const sha256 = async (bytes: Bytes) =>
	[...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");

/** How the page is to look: `Look` of yueditor-render. */
export interface PageLook {
	font: string;
	/** Only where it is not the usual, or every page would seem to have changed. */
	headingWeight?: number;
	paragraphIndent: "first" | "all";
	spacing: boolean;
	textSize: number;
	codeSize: number;
}
export interface Written {
	title: string;
	blocks: NoteDocument;
	look: PageLook;
}

/** With the keys in order: a note that came from another device may have them in another one. */
const sorted = (_: string, value: unknown) =>
	value && typeof value === "object" && !Array.isArray(value)
		? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
		: value;

/** Changes when, and only when, readers would see something else. */
export const versionOf = ({ title, blocks, look }: Written) =>
	sha256(new TextEncoder().encode(JSON.stringify({ title, blocks, look }, sorted)) as Bytes);

interface PageFile {
	name: string;
	type: string;
	file: string;
	saved?: string;
}

const EMBEDDED = /^\s*data:([\w.+-]+\/[\w.+-]+)?[^,]*;base64,/;

/** What is embedded in the note, as files beside the page: they are sent once, and load one by one. */
export async function takeApart(blocks: NoteDocument) {
	const files = new Map<string, PageFile & { bytes: Bytes }>();
	const apart = async (value: unknown): Promise<unknown> => {
		if (Array.isArray(value)) return Promise.all(value.map(apart));
		if (!value || typeof value !== "object") return value;
		const fields = value as Record<string, unknown>;
		const { src, name } = fields;
		const head = typeof src === "string" ? EMBEDDED.exec(src) : null;
		const copy = Object.fromEntries(
			await Promise.all(Object.entries(fields).map(async ([key, field]) => [key, await apart(field)])),
		);
		if (!head) return copy;
		let bytes: Bytes;
		try {
			bytes = Uint8Array.from(atob((src as string).slice(head[0].length)), (letter) => letter.charCodeAt(0));
		} catch {
			// Damaged: it stays as it is, as in the note.
			return copy;
		}
		const [, type = "application/octet-stream"] = head;
		const file = await sha256(bytes);
		const saved = typeof name === "string" ? name : "";
		// The same picture twice is one file; the same attachment may have two names.
		const same = `${file} ${type} ${saved}`;
		const known = files.get(same) ?? { name: String(files.size + 1), type, file, bytes, ...(saved && { saved }) };
		files.set(same, known);
		return { ...copy, src: known.name };
	};
	return { blocks: (await apart(blocks)) as NoteDocument, files: [...files.values()] };
}

/** The first time, or in place of what was there. */
export async function publish(noteId: string, written: Written, listed: boolean) {
	const { title, look } = written;
	try {
		const version = await versionOf(written);
		const { blocks, files } = await takeApart(written.blocks);
		if (files.length) {
			const body = JSON.stringify({ files: files.map(({ file }) => file) });
			const { missing } = (await (await ask("/missing", { method: "POST", body })).json()) as { missing: string[] };
			for (const file of new Set(missing)) {
				const bytes = files.find((each) => each.file === file)?.bytes;
				await ask(`/files/${file}`, { method: "PUT", body: bytes }, FILE_PATIENCE_MS);
			}
		}
		const named = files.map(({ bytes, ...file }) => file);
		const body = JSON.stringify({ title, version, listed, blocks, look, files: named });
		await ask(`/notes/${encodeURIComponent(noteId)}`, { method: "PUT", body }, FILE_PATIENCE_MS);
	} catch (error) {
		throw new Error(say(error));
	}
	await loadPages();
}

const end = (noteId: string) => ask(`/notes/${encodeURIComponent(noteId)}`, { method: "DELETE" });

/** The page is gone, for everybody and for good. */
export async function takeBack(noteId: string) {
	await end(noteId).catch((error) => {
		throw new Error(say(error));
	});
	const now = store.get();
	if (now.state === "ready") store.set({ ...now, pages: now.pages.filter(({ note }) => note !== noteId) });
}

/** Their notes were deleted for good. Tells how many are still public, because the server was not reached. */
export async function takeBackErased(noteIds: string[]): Promise<number> {
	if (!settings.get().syncServer) return 0;
	await loadPages();
	const gone = new Set(noteIds);
	const open = pagesNow().filter(({ note }) => gone.has(note));
	const done = await Promise.allSettled(open.map(({ note }) => takeBack(note)));
	return done.filter(({ status }) => status === "rejected").length;
}
