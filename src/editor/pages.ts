import { settings } from "../data/settings";
import { createStore } from "../data/store";
import { explain } from "./sync";

/**
 * Notes that anybody may read who has the address. The page is made here, as
 * the export makes it; the server only keeps it and gives it out. See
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

/** Changes when, and only when, readers would see something else. */
export const versionOf = (html: string) => sha256(new TextEncoder().encode(html) as Bytes);

interface PageFile {
	name: string;
	type: string;
	file: string;
	saved?: string;
}

const EMBEDDED = /(\s(?:src|href|poster)=")data:([\w.+-]+\/[\w.+-]+)?[^,"]*;base64,([^"]+)"(?:(\sdownload=")([^"]*)")?/g;
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** What is embedded in the page, as files beside it: they are sent once, and load one by one. */
export async function takeApart(html: string) {
	const files = new Map<string, PageFile & { bytes: Bytes }>();
	const parts: string[] = [];
	let from = 0;
	for (const found of html.matchAll(EMBEDDED)) {
		const [whole, before, type = "application/octet-stream", data, download = "", called = ""] = found;
		let bytes: Bytes;
		try {
			bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
		} catch {
			// Damaged: it stays as it is, as in the note.
			continue;
		}
		const file = await sha256(bytes);
		const saved = called.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]);
		// The same picture twice is one file; the same attachment may have two names.
		const same = `${file} ${type} ${saved}`;
		const known = files.get(same) ?? { name: String(files.size + 1), type, file, bytes, ...(saved && { saved }) };
		files.set(same, known);
		parts.push(html.slice(from, found.index), before, known.name, '"', download && `${download}${called}"`);
		from = found.index + whole.length;
	}
	return { html: parts.join("") + html.slice(from), files: [...files.values()] };
}

/** `html`: the whole page, as it is exported. The first time, or in place of what was there. */
export async function publish(noteId: string, title: string, whole: string, listed: boolean) {
	try {
		const version = await versionOf(whole);
		const { html, files } = await takeApart(whole);
		if (files.length) {
			const body = JSON.stringify({ files: files.map(({ file }) => file) });
			const { missing } = (await (await ask("/missing", { method: "POST", body })).json()) as { missing: string[] };
			for (const file of new Set(missing)) {
				const bytes = files.find((each) => each.file === file)?.bytes;
				await ask(`/files/${file}`, { method: "PUT", body: bytes }, FILE_PATIENCE_MS);
			}
		}
		const named = files.map(({ bytes, ...file }) => file);
		const body = JSON.stringify({ title, version, listed, html, files: named });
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
