import { type Block, createVault, type SyncProvider, type SyncSession, type SyncTarget, type VaultKeys } from "@yumg/yueditor/sync";
import { findAny, getLibrary, saveNote } from "../data/library";
import { recordsIn } from "../data/memory";
import { repository } from "../data/repository";
import { settings } from "../data/settings";
import { createStore } from "../data/store";
import { onOtherTab, tellTabs } from "../data/tabs";
import type { NoteDocument } from "../data/types";
import { alone } from "./alone";
import { summarize } from "./document";
import { askShare, followCopy, held, makeCode, PULL_MS, ShareError, type ShareState, sealWith, serverOf } from "./pairing";
import { randomLetters } from "./secret";
import { openNotes, sure } from "./syncNotes";

/**
 * Notes that are open on a computer that is not one's own, seen from the
 * device that opened them. It keeps each in step with a copy on the server,
 * which is all that computer gets. See docs/write-elsewhere.md.
 */

/** Kept in the store of the sync, by note. */
interface Kept {
	address: string;
	key: string;
	keys: VaultKeys;
	/** Goes to the other computer, sealed with a code. */
	password: string;
	writes: boolean;
	/** By this device's clock. */
	until: number;
}
export interface Share extends Kept {
	/** `offline`: the server could not be asked. */
	guest: ShareState["guest"] | "offline";
	/** The code that was made last, while it is good. Only in this tab. */
	code?: { text: string; until: number };
}

const SHARE = "share/";
const BASE = "share-base/";
const LOCK = "yuwanglu:share";
/** How often to look whether something was written there, with the note not open here. */
const LOOK_MS = 5000;

const shares = createStore<ReadonlyMap<string, Share>>(new Map());
export const useShares = shares.use;
export const isShared = (noteId: string) => shares.get().has(noteId);
/** This tab does it: open pages follow the copy themselves. */
const working = createStore(false);

function change(noteId: string, part: Partial<Share>) {
	const old = shares.get().get(noteId);
	if (!old) return;
	const next = { ...old, ...part };
	// Asked every few seconds: pages are not drawn again for nothing.
	if (Math.abs(next.until - old.until) < 2000) next.until = old.until;
	if (next.until === old.until && next.guest === old.guest && next.code === old.code) return;
	shares.set(new Map(shares.get()).set(noteId, next));
}

export function explainShare(error: unknown) {
	const status = error instanceof ShareError ? error.status : (error as { status?: number }).status;
	if (status === 401) return "已经断开了，请重新生成配对码";
	if (status === 404) return "服务器的版本太旧，请先更新服务器";
	if (status) return `服务器出了问题（${status}）`;
	return "连不上服务器，请检查网络后再试";
}

/* ---------------------------------- copy --------------------------------- */

/** Set while something that was written on the other computer comes in. */
let coming = false;
/** Asked by the editor: that counts as written here, and gives the note a new date. */
export const comesFromGuest = () => coming;

/** What the session with the copy remembers, a small record for each note. */
const baseOf = (noteId: string) =>
	recordsIn(
		async () => ((await repository.sync.get(BASE + noteId)) as Record<string, Map<string, unknown>> | undefined) ?? {},
		async (all) => {
			// Ended meanwhile: nothing is left behind.
			if (isShared(noteId)) await repository.sync.set(BASE + noteId, all);
		},
	);

/** The sessions of notes that are open here. */
const live = new Map<string, SyncSession>();

const follow = (noteId: string, { address, key, keys }: Kept, pullInterval: number, persist: () => Promise<void>) =>
	followCopy(address, key, keys, { initial: "merge", kv: baseOf(noteId), pullInterval, persist });

/** Send and fetch once, with no editor in between. What changes meanwhile is left for the next time. */
async function syncClosed(noteId: string, share: Kept) {
	const document = await repository.readDocument(noteId);
	// To the server, no blocks would mean that all were deleted.
	if (!document?.length) throw new Error("The note cannot be read");
	const target = held(document as Block[]);
	let version = findAny(noteId)?.updatedAt;
	let came = false;
	target.subscribeChanges(() => {
		came = true;
	});
	const session = follow(noteId, share, 0, async () => {
		if (!came) return;
		if (openNotes.has(noteId) || findAny(noteId)?.updatedAt !== version) throw new Error("Changed meanwhile");
		came = false;
		const next = target.state.blocks as NoteDocument;
		await sure(saveNote(noteId, "", next, summarize(next), true));
		version = findAny(noteId)?.updatedAt;
	}).connect(target);
	try {
		await session.flush();
	} finally {
		session.destroy();
	}
}

/** The same document for two sessions: what one of them brings is for the other as if written here. */
function twoSided(store: SyncTarget) {
	let applying: object | null = null;
	return (arrives = (apply: () => void) => apply()): SyncTarget => {
		const me = {};
		return {
			get state() {
				return store.state;
			},
			subscribeChanges: (listener) =>
				store.subscribeChanges((change) =>
					listener(change.origin === "remote" && applying !== me ? { ...change, origin: "edit" } : change),
				),
			applyRemote(changes) {
				const before = applying;
				applying = me;
				try {
					arrives(() => store.applyRemote(changes));
				} finally {
					applying = before;
				}
			},
			load: (blocks) => store.load(blocks),
		};
	};
}

/**
 * For the page of a note that is open elsewhere: the copy, and `own`, which
 * follows the user's other devices, in one. An editor takes only one.
 */
export function withShare(noteId: string, own?: SyncProvider): SyncProvider {
	return {
		docId: own?.docId,
		connect(store, environment) {
			const share = shares.get().get(noteId);
			const side = twoSided(store);
			const mine = own?.connect(side(), environment);
			const copy =
				share &&
				follow(noteId, share, PULL_MS, () => sure(openNotes.get(noteId)?.save())).connect(
					side((apply) => {
						coming = true;
						try {
							apply();
						} finally {
							coming = false;
						}
					}),
				);
			if (copy) live.set(noteId, copy);
			const main = mine ?? copy;
			return {
				get status() {
					return main?.status ?? "synced";
				},
				get error() {
					return main?.error ?? null;
				},
				// The copy is this device's own, whatever the guest may do.
				get canWrite() {
					return mine?.canWrite ?? true;
				},
				get cursor() {
					return main?.cursor ?? "";
				},
				get pending() {
					return main?.pending ?? false;
				},
				subscribe: (listener) => main?.subscribe(listener) ?? (() => {}),
				pull: async () => void (await Promise.all([mine?.pull(), copy?.pull()])),
				flush: async () => void (await Promise.all([mine?.flush(), copy?.flush().catch(() => {})])),
				destroy() {
					if (copy && live.get(noteId) === copy) live.delete(noteId);
					copy?.destroy();
					mine?.destroy();
				},
			};
		},
	};
}

/** For the page of a note: whether to use `withShare` in this tab. */
export function useSharedHere(noteId: string) {
	const here = working.use();
	return shares.use().has(noteId) && here;
}

/* -------------------------------- the work ------------------------------- */

/** When each was last in step: how the copy was, and the note. */
const seen = new Map<string, string>();

async function settle(noteId: string, share: Kept) {
	const session = live.get(noteId);
	if (!session) return syncClosed(noteId, share);
	await session.pull();
	await session.flush();
}

async function forget(noteId: string) {
	const rest = new Map(shares.get());
	rest.delete(noteId);
	shares.set(rest);
	seen.delete(noteId);
	await repository.sync.delete(SHARE + noteId);
	await repository.sync.delete(BASE + noteId);
	tellTabs({ shares: true });
}

/** The guest is out already: fetch what it wrote last, then clear up. */
async function finish(noteId: string, share: Kept) {
	const note = findAny(noteId);
	if (note && !note.deletedAt) await settle(noteId, share);
	await askShare(share.address, share.key, "/end", {});
	await forget(noteId);
}

/** How it stands on the server; null when it is over there. */
async function ask(noteId: string, share: Kept) {
	try {
		const state = await askShare(share.address, share.key);
		change(noteId, {
			until: Date.now() + state.left * 1000,
			guest: state.guest,
			...(state.code ? {} : { code: undefined }),
		});
		return state;
	} catch (error) {
		if (error instanceof ShareError && error.status === 401) {
			await forget(noteId);
			return null;
		}
		change(noteId, { guest: "offline" });
		throw error;
	}
}
/** For the panel, while it is open. */
export async function lookAt(noteId: string) {
	const share = shares.get().get(noteId);
	if (share) await ask(noteId, share).catch(() => {});
}

async function lookAfter(noteId: string, share: Share) {
	const note = findAny(noteId);
	if (!note || note.deletedAt) {
		await askShare(share.address, share.key, "/extend", { seconds: 0 });
		return finish(noteId, share);
	}
	const state = await ask(noteId, share);
	if (!state) return;
	if (state.left <= 0) return finish(noteId, share);
	if (openNotes.has(noteId)) return void seen.delete(noteId);
	const now = `${state.rev} ${note.updatedAt}`;
	if (seen.get(noteId) === now) return;
	await syncClosed(noteId, share);
	// What was sent makes it another number: then once more, for nothing.
	seen.set(noteId, now);
}

let wake = () => {};
async function work() {
	working.set(true);
	try {
		while (shares.get().size) {
			if (!document.hidden)
				for (const [noteId, share] of shares.get())
					await lookAfter(noteId, share).catch((error) => {
						// Tried again in a moment.
						if (error instanceof ShareError && error.status === 401) return forget(noteId);
						if (!(error instanceof ShareError)) console.warn(error);
					});
			await new Promise<void>((resolve) => {
				wake = resolve;
				window.setTimeout(resolve, LOOK_MS);
			});
		}
	} finally {
		working.set(false);
	}
}
document.addEventListener("visibilitychange", () => wake());

let started = false;
function start() {
	if (started || !shares.get().size) return;
	started = true;
	void alone(LOCK, new AbortController().signal, work)
		.catch(console.error)
		.finally(() => {
			started = false;
			start();
		});
}

/** What is kept, as it is now; what only this tab knows stays. */
async function read() {
	const found = new Map<string, Share>();
	for (const key of await repository.sync.keys()) {
		if (!key.startsWith(SHARE)) continue;
		const noteId = key.slice(SHARE.length);
		const kept = (await repository.sync.get(key)) as Kept | undefined;
		const { guest = "none", code } = shares.get().get(noteId) ?? {};
		if (kept) found.set(noteId, { ...kept, guest, code });
	}
	shares.set(found);
	start();
}

let known = "";
/** Once the notes are read, and when another server was chosen. */
export function startShares() {
	const { syncServer } = settings.get();
	if (known === syncServer || getLibrary().status !== "ready") return;
	known = syncServer;
	if (!syncServer) return shares.set(new Map());
	void read().catch(console.error);
}
onOtherTab(({ shares }) => {
	if (shares) void read().catch(console.error);
});

/* --------------------------------- asked --------------------------------- */

/** Open this note for another computer. The first code comes with it. Throws what to tell. */
export async function openElsewhere(noteId: string, seconds: number, writes: boolean) {
	const { syncServer: address, syncKey } = settings.get();
	let key = "";
	try {
		await sure(openNotes.get(noteId)?.save());
		({ key } = await askShare<{ key: string }>(address, syncKey, "", { seconds, writes }));
		const password = randomLetters(30, 30);
		const keys = await createVault(serverOf(address, key), password);
		const share: Kept = { address, key, keys, password, writes, until: Date.now() + seconds * 1000 };
		// All of it is there before anybody can look.
		await repository.sync.delete(BASE + noteId);
		await upload(noteId, share);
		await repository.sync.set(SHARE + noteId, share);
		shares.set(new Map(shares.get()).set(noteId, { ...share, guest: "none" }));
	} catch (error) {
		console.error(error);
		if (key) void askShare(address, key, "/end", {}).catch(() => {});
		throw new Error(explainShare(error));
	}
	tellTabs({ shares: true });
	start();
	await newCode(noteId);
}

/** The first time. The next session finds the same there, and nothing to do. */
async function upload(noteId: string, { address, key, keys }: Kept) {
	const document = await repository.readDocument(noteId);
	if (!document?.length) throw new Error("The note cannot be read");
	const session = followCopy(address, key, keys, { initial: "merge", kv: recordsIn(), pullInterval: 0 }).connect(
		held(document as Block[]),
	);
	try {
		await session.flush();
	} finally {
		session.destroy();
	}
}

/** Another computer, or the same one again. Throws what to tell. */
export async function newCode(noteId: string) {
	const share = shares.get().get(noteId);
	if (!share) return;
	try {
		const text = makeCode();
		const { left } = await askShare<{ left: number }>(share.address, share.key, "/code", await sealWith(text, share.password));
		change(noteId, { code: { text, until: Date.now() + left * 1000 } });
	} catch (error) {
		throw new Error(explainShare(error));
	}
}

/** From now on. Throws what to tell. */
export async function extendShare(noteId: string, seconds: number) {
	const share = shares.get().get(noteId);
	if (!share) return;
	const until = Date.now() + seconds * 1000;
	try {
		await askShare(share.address, share.key, "/extend", { seconds });
		const { guest: _, code: __, ...kept } = share;
		await repository.sync.set(SHARE + noteId, { ...kept, until });
		change(noteId, { until });
	} catch (error) {
		throw new Error(explainShare(error));
	}
}

/** The other computer is out at once. Throws when it is not. */
export async function endShare(noteId: string) {
	const share = shares.get().get(noteId);
	if (!share) return;
	try {
		await askShare(share.address, share.key, "/extend", { seconds: 0 });
	} catch (error) {
		if (error instanceof ShareError && error.status === 401) return forget(noteId);
		throw new Error(explainShare(error));
	}
	change(noteId, { until: Date.now(), guest: "none", code: undefined });
	// If it does not get through now, the work goes on trying.
	await finish(noteId, share).catch(console.error);
}

/** No server any more: whatever does not get through ends by itself. */
export async function endShares() {
	await Promise.all([...shares.get().keys()].map((noteId) => endShare(noteId).catch(console.error)));
	shares.set(new Map());
	known = "";
}
