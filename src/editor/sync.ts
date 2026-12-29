import {
	changeVaultPassword,
	createVault,
	createVaultCodec,
	hasVault,
	type LibrarySync,
	type OpenDocument,
	openVault,
	VaultError,
	type VaultKeys,
} from "@yumg/yueditor/sync";
import { getLibrary, joinNotebooks, onWritten, tidy } from "../data/library";
import { repository } from "../data/repository";
import { changeSettings, type Settings, settings } from "../data/settings";
import { joinPacks, loadStickers, tidyStickers } from "../data/stickers";
import { createStore } from "../data/store";
import { alone } from "./alone";
import { followNews, lookForNews } from "./news";
import { serverOf } from "./pairing";
import { randomLetters } from "./secret";
import { endShares, startShares } from "./share";
import { createRecordSync, loadRecords } from "./records";
import { createRequestSync, forgetRequests, loadRequests, tidyRequests } from "./requests";
import { loadKept } from "./storage";
import { createKeptSyncs } from "./syncKept";
import { createNoteSync, type OpenNote, openNotes } from "./syncNotes";
import { createStickerSync } from "./syncStickers";
import { nothingDue, startVersions, type VersionsRunning } from "./syncVersions";
import { hasVersions } from "./versions";

/**
 * Keeps this device in step with others, through a server of one's own. An
 * extra: without it the app is the same, and with it notes are still all here.
 * All that the server gets is sealed on the device, under a password it never
 * sees. Settings stay on each device.
 */

export interface SyncStatus {
	/** `off`: no server, or not for now. `elsewhere`: another tab of this browser does it. `waiting`: until asked. */
	state: "off" | "elsewhere" | "waiting" | "syncing" | "synced" | "offline" | "error";
	/** What to do about an error. */
	message?: string;
	/** When this device was last in step. */
	at?: number;
}

export { type OpenDocument, type OpenNote, openNotes };

const OFF: SyncStatus = { state: "off" };
const status = createStore<SyncStatus>(OFF);
export const useSyncStatus = status.use;

const linked = createStore<LibrarySync | null>(null);
/** For the page of a note: see `LibrarySync.open`. Null while this tab does not sync. */
export const useRunningSync = linked.use;

/** What this device remembers besides what the package does. */
const KEYS = "keys";
const AT = "at";
const NOTES_JOINED = "joined";
const STICKERS_JOINED = "stickers-joined";
const RECORDS_JOINED = "records-joined";

/** Only one tab syncs: they share the notes, and what is remembered. */
const LOCK = "yuwanglu:sync";

export function explain(error: unknown): string {
	if (error instanceof VaultError)
		return {
			password: "密码不对",
			exists: "另一台设备刚刚设置了密码，请重新连接，输入那个密码",
			missing: "服务器上的笔记没有了，请断开后重新连接",
			damaged: "服务器上有内容打不开，可能是用别的密码加密的",
		}[error.code];
	const { status: code, code: name } = error as { status?: number; code?: string };
	if (name === "blob-missing") return "服务器上少了一个文件，有内容没有取到";
	if (name === "storage") return "服务器的文件存储出了问题";
	if (code === 401) return "密钥不对，或者已经停用";
	if (code === 413) return "有内容太大，服务器不收";
	if (code === 404) return "这个地址上没有找到鱼忘的服务器";
	if (code) return `服务器出了问题（${code}）`;
	return settings.get().syncMode === "auto" ? "连不上服务器，联网后会自动继续" : "连不上服务器，请检查网络后再试";
}

/* --------------------------------- running -------------------------------- */

type Part = "notes" | "stickers" | "versions" | "records" | "requests" | "kept" | "agent" | "keys";
type PartState = "syncing" | "synced" | "offline" | "error";
const WORST: PartState[] = ["error", "offline", "syncing", "synced"];
const REMEMBER_AT_MS = 60_000;

/** How all parts together stand. */
function createReport() {
	const parts = new Map<Part, { state: PartState; error?: unknown }>();
	let remembered = 0;
	return (part: Part, state: PartState, error?: unknown) => {
		parts.set(part, { state, error });
		const all = [...parts.values()];
		const worst = WORST.find((each) => all.some((one) => one.state === each)) ?? "synced";
		const { at } = status.get();
		if (worst === "synced") {
			const now = Date.now();
			status.set({ state: worst, at: now });
			if (now - remembered < REMEMBER_AT_MS) return;
			remembered = now;
			void repository.sync.set(AT, now).catch(console.error);
			return;
		}
		const wrong = all.find((one) => one.state === worst)?.error;
		status.set({ state: worst, message: wrong ? explain(wrong) : undefined, at });
	};
}

/** Once for this device and server, after both have all there is. */
async function join(name: string, sync: LibrarySync, run = () => {}) {
	if (await repository.sync.get(name)) return;
	await sync.sync();
	await run();
	await repository.sync.set(name, true);
}

interface Running {
	/** Everything, both ways. Throws nothing: the status tells. */
	sync(): Promise<void>;
	stop(): void;
}

async function begin({ syncServer, syncKey, syncStickers, syncAgent, syncModelKeys, syncConflicts }: Settings): Promise<Running | null> {
	const keys = (await repository.sync.get(KEYS)) as VaultKeys | undefined;
	if (!keys) {
		status.set({ state: "error", message: "这台设备上没有密码了，请断开后重新连接" });
		return null;
	}
	const server = serverOf(syncServer, syncKey);
	const codec = createVaultCodec({ ...server, keys });
	const report = createReport();
	const shared = { ...server, codec, state: repository.sync };

	const notes = createNoteSync({
		...shared,
		conflicts: syncConflicts,
		// One small request while the app is on the screen, for two devices side by side.
		pullInterval: 10_000,
		onStatus(state, error) {
			if (state === "synced") {
				// All that the server has is here now.
				joinNotebooks();
				tidy();
			}
			report("notes", state as PartState, error);
			// Also what did not get through before.
			if (state === "synced") void versions?.sync().catch(() => {});
		},
	});
	const joined = join(NOTES_JOINED, notes);

	let stickers: LibrarySync | null = null;
	let versions: VersionsRunning | null = null;
	let records: LibrarySync | null = null;
	let requests: LibrarySync | null = null;
	let kept: ReturnType<typeof createKeptSyncs> | null = null;
	let stopped = false;
	const listening = new AbortController();
	/** The notes first; those of a device that is new may take a while. */
	const others = (async () => {
		await joined.catch(() => notes.sync()).catch(() => {});
		if (stopped) return;
		versions = startVersions({
			server,
			keys,
			noteIds: () => hasVersions([...getLibrary().notes, ...getLibrary().deleted].map((note) => note.id)),
			report: (state, error) => report("versions", state, error),
		});
		const also: Promise<unknown>[] = [versions.sync()];
		if (syncStickers) {
			await loadStickers();
			if (stopped) return;
			stickers = createStickerSync({
				...shared,
				pullInterval: 30_000,
				onStatus(state, error) {
					if (state === "synced") tidyStickers();
					report("stickers", state as PartState, error);
				},
			});
			also.push(join(STICKERS_JOINED, stickers, joinPacks));
		}
		// All that are here have to be known: one that is missing counts as removed.
		await loadRecords();
		if (stopped) return;
		records = createRecordSync({
			...shared,
			pullInterval: 60_000,
			onStatus: (state, error) => report("records", state as PartState, error),
		});
		also.push(join(RECORDS_JOINED, records));
		await loadRequests();
		if (stopped) return;
		requests = createRequestSync({
			...shared,
			// What AI tools ask for is told at once; this is for what another device decided.
			pullInterval: 60_000,
			onStatus(state, error) {
				if (state === "synced") void tidyRequests().catch(console.error);
				report("requests", state as PartState, error);
			},
		});
		also.push(requests.sync());
		if (syncAgent || syncModelKeys) {
			await loadKept();
			if (stopped) return;
			kept = createKeptSyncs(
				{ ...shared, pullInterval: 30_000 },
				(part, state, error) => report(part, state as PartState, error),
				{ agent: syncAgent, keys: syncModelKeys },
			);
			also.push(...kept.all.map((each) => each.sync()));
		}
		await Promise.allSettled(also);
		if (stopped) return;
		void followNews(listening.signal, () => {
			void requests?.sync().catch(() => {});
			// They may have remembered something.
			void kept?.agent?.sync().catch(() => {});
			void notes.sync().catch(() => {});
		});
	})().catch(console.error);

	onWritten(() => {
		notes.changed();
		stickers?.changed();
		records?.changed();
		requests?.changed();
		for (const each of kept?.all ?? []) each.changed();
	});
	linked.set(notes);
	return {
		async sync() {
			// Pages of open notes link themselves first: then what is written there goes along.
			await new Promise((resolve) => window.setTimeout(resolve));
			await others;
			await Promise.allSettled([
				notes.sync(),
				stickers?.sync(),
				versions?.sync(),
				records?.sync(),
				requests?.sync(),
				...(kept?.all ?? []).map((each) => each.sync()),
			]);
		},
		stop() {
			stopped = true;
			listening.abort();
			onWritten(() => {});
			linked.set(null);
			notes.destroy();
			stickers?.destroy();
			records?.destroy();
			requests?.destroy();
			for (const each of kept?.all ?? []) each.destroy();
			versions?.stop();
		},
	};
}

const ended = (signal: AbortSignal) =>
	new Promise<void>((resolve) => {
		if (signal.aborted) resolve();
		signal.addEventListener("abort", () => resolve());
	});

/** All that makes it another sync than before. */
const chosen = ({ syncServer, syncKey, syncMode, syncStickers, syncVersions, syncAgent, syncModelKeys, syncConflicts }: Settings) =>
	JSON.stringify([syncServer, syncKey, syncMode, syncStickers, syncVersions, syncAgent, syncModelKeys, syncConflicts]);

/** What runs in this tab, or waits to. `ask`: do it now. */
let current: { as: string; stop: AbortController; ask(): Promise<void> } | null = null;

/** Once the notes are read, and whenever the settings change, here or in another tab. */
export function startSync() {
	const now = settings.get();
	startShares();
	const as = chosen(now);
	if (current?.as === as) return;
	const { at } = status.get();
	if (current) {
		current.stop.abort();
		current = null;
	}
	if (!now.syncServer) {
		nothingDue();
		status.set(OFF);
		return;
	}
	if (now.syncMode === "off" || getLibrary().status !== "ready") {
		status.set({ ...OFF, at });
		return;
	}
	const stop = new AbortController();
	const { signal } = stop;
	const failed = (error: unknown) => {
		if (!signal.aborted) console.error(error);
	};
	const rest = () => {
		const { state, message, at } = status.get();
		const wrong = state === "error" || state === "offline";
		status.set({ state: "waiting", message: wrong ? message : undefined, at });
	};

	let running: Running | null = null;
	const run = (until: (running: Running) => Promise<void>) => async () => {
		if (signal.aborted) return;
		running = await begin(now);
		if (running) await Promise.race([until(running), ended(signal)]);
		running?.stop();
		running = null;
	};
	const all = run(() => ended(signal));
	const once = run((running) => running.sync());
	let asked: Promise<void> | null = null;
	current = {
		as,
		stop,
		ask:
			now.syncMode === "auto"
				? async () => running?.sync()
				: () => {
						status.set({ state: "syncing", at: status.get().at });
						asked ??= alone(LOCK, signal, once)
							.catch(failed)
							.finally(() => {
								asked = null;
								if (!signal.aborted) rest();
							});
						return asked;
					},
	};
	if (now.syncMode === "auto") {
		status.set({ state: "syncing", at });
		void alone(LOCK, signal, all, () => status.set({ state: "elsewhere" })).catch(failed);
	} else status.set({ state: "waiting", at });
	if (at) return;
	void repository.sync.get(AT).then((before) => {
		const { at, ...rest } = status.get();
		if (!signal.aborted && !at && typeof before === "number") status.set({ ...rest, at: before });
	}, failed);
}

settings.subscribe(startSync);

/** Ask now, as when a list is pulled down; says how it went. */
export async function syncNow() {
	lookForNews();
	await current?.ask();
	return status.get();
}

/* -------------------------------- connecting ------------------------------- */

/** A server that answered, before the password is asked for. */
export interface FoundServer {
	address: string;
	key: string;
	/** Notes are there already, under a password. Else this device chooses one. */
	locked: boolean;
}

const PATIENCE_MS = 15_000;

/** See whether there is a server that knows the key; throws what to tell when not. `asking` gives up. */
export async function findServer(address: string, key: string, asking: AbortController): Promise<FoundServer> {
	if (!globalThis.crypto?.subtle) throw new Error("浏览器只在 https 的页面上提供加密，请用 https 的地址打开鱼忘");
	// Some may copy the address from where the server's own requests go.
	const bare = address.trim().replace(/(\/api\/sync)?\/*$/i, "");
	const timer = window.setTimeout(() => asking.abort(), PATIENCE_MS);
	const unreachable = () => {
		throw new Error("连不上这个地址，请检查地址和网络");
	};
	try {
		const found = { address: /^https?:\/\//i.test(bare) ? bare : `https://${bare}`, key: key.trim() };
		const server = serverOf(found.address, found.key);
		const { signal } = asking;
		const response = await fetch(`${server.url}/docs/index/info`, { headers: server.headers, signal }).catch(unreachable);
		const info = await response.json().catch(() => null);
		if (!response.ok) throw new Error(explain({ status: response.status }));
		if (!info?.protocol) throw new Error(explain({ status: 404 }));
		if (!info.features?.blobs) throw new Error("服务器没有存放文件的地方，请更新服务器，或者检查它的设置");
		const within: typeof fetch = (input, init) => fetch(input, { ...init, signal });
		const locked = await hasVault({ ...server, fetch: within }).catch((error) => {
			throw new Error(explain(error));
		});
		return { ...found, locked };
	} finally {
		window.clearTimeout(timer);
	}
}

/** Begin with it, unless `signal` gives up. Throws what to tell, such as that the password is wrong. */
export async function startWith({ address, key, locked }: FoundServer, password: string, signal: AbortSignal) {
	const server = serverOf(address, key);
	const keys = await (locked ? openVault : createVault)(server, password.trim()).catch((error) => {
		throw new Error(explain(error));
	});
	if (signal.aborted) return;
	await disconnectSync();
	await repository.sync.set(KEYS, keys);
	changeSettings({ syncServer: address, syncKey: key });
}

/** Long enough not to be guessed, and to be written down. */
export const makePassword = () => randomLetters(20, 5);

/** The other devices go on, and need the new one only when they are connected again. */
export async function changePassword(old: string, next: string): Promise<void> {
	const { syncServer, syncKey } = settings.get();
	await changeVaultPassword(serverOf(syncServer, syncKey), old.trim(), next.trim()).catch((error) => {
		throw new Error(error instanceof VaultError && error.code === "exists" ? "另一台设备刚刚改了密码" : explain(error));
	});
}

/** The notes stay, here and there. Connecting again puts both together. */
export async function disconnectSync() {
	await endShares();
	changeSettings({ syncServer: "", syncKey: "" });
	const clear = async () => {
		await repository.sync.clear();
		await forgetRequests();
	};
	// Another tab may be the one that syncs: not before it has stopped, or it would write some of it again.
	await (navigator.locks ? navigator.locks.request(LOCK, clear) : clear());
}
