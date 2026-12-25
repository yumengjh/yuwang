import { type Block, openVault, type SyncProvider, type SyncSession } from "@yumg/yueditor/sync";
import { recordsIn } from "../data/memory";
import { createStore } from "../data/store";
import type { NoteDocument } from "../data/types";
import { toPlainText } from "./document";
import { askShare, followCopy, held, openWith, PULL_MS, ShareError, serverOf } from "./pairing";

/**
 * A note of somebody's on this computer, for a while. All of it is in memory:
 * see docs/write-elsewhere.md, and src/editor/share.ts for the other side.
 */

/** The app comes from the server that has the notes. */
const ADDRESS = location.origin;
/** How often to see how much time is left. */
const LOOK_MS = 15_000;
/** Before the time is over, what was written last is sent. */
const LAST_MS = 1500;

export interface GuestState {
	/** By this computer's clock. */
	until: number;
	/** What is written here does not get through at the moment. */
	offline: boolean;
	/** Over: here with what was not sent any more, if there is something. */
	over: { lost: string } | null;
}

export interface Guest {
	document: NoteDocument;
	writes: boolean;
	sync: SyncProvider;
	use(): GuestState;
	/** Give it back, with all that was written; throws when that does not get through. */
	end(): Promise<void>;
}

/** Throws what to tell. */
export async function openPaired(code: string): Promise<Guest> {
	if (!globalThis.crypto?.subtle) throw new Error("浏览器只在 https 的页面上提供加密，请用 https 的地址打开");
	const { name, open } = await openWith(code);
	const { key, sealed } = await askShare<{ key: string; sealed: string }>(ADDRESS, null, "/claim", { name }).catch(
		(error: ShareError) => {
			throw new Error(
				error.status === 404
					? "没有这个配对码，或者已经过期、用过了"
					: error.status
						? `服务器出了问题（${error.status}）`
						: "连不上服务器，请检查网络后再试",
			);
		},
	);
	try {
		return await begin(key, await open(sealed));
	} catch (error) {
		console.error(error);
		void askShare(ADDRESS, key, "/end", {}).catch(() => {});
		throw new Error("没有打开，配对码已经用掉，请在手机上再生成一个");
	}
}

async function begin(key: string, password: string): Promise<Guest> {
	const keys = await openVault(serverOf(ADDRESS, key), password);
	const kv = recordsIn();
	const follow = (pullInterval: number) => followCopy(ADDRESS, key, keys, { initial: "server", kv, pullInterval });

	// The text first: an editor that is already there could be written in before it comes.
	const target = held([]);
	const first = follow(0).connect(target);
	await first.pull();
	const { error } = first;
	first.destroy();
	if (error) throw error;
	const document = target.state.blocks as NoteDocument;
	if (!document.length) throw new Error("There is no note");
	const { left, writes } = await askShare(ADDRESS, key);

	const state = createStore<GuestState>({ until: Date.now() + left * 1000, offline: false, over: null });
	const change = (part: Partial<GuestState>) => state.set({ ...state.get(), ...part });
	let session: SyncSession | null = null;
	let blocks: () => Block[] = () => [];
	/** Written here, and not on the server yet. */
	let unsent = false;

	const timers = [window.setInterval(() => void look(), LOOK_MS)];
	let last = 0;
	function plan() {
		window.clearTimeout(last);
		if (state.get().over) return;
		const rest = state.get().until - Date.now();
		if (rest <= 0) return over();
		// Longer than a timer can wait: `look` plans it again.
		last = window.setTimeout(
			() => {
				if (rest > LAST_MS) void session?.flush().catch(() => {});
				plan();
			},
			Math.min(rest > LAST_MS ? rest - LAST_MS : rest, 60 * 60 * 1000),
		);
	}
	function over(lost = unsent ? toPlainText(blocks() as NoteDocument) : "") {
		if (state.get().over) return;
		for (const timer of timers) window.clearInterval(timer);
		window.clearTimeout(last);
		window.removeEventListener("beforeunload", ask);
		window.removeEventListener("pagehide", leave);
		// Its editor goes with this, and the document with that.
		change({ over: { lost } });
		blocks = () => [];
	}
	async function look() {
		try {
			const { left } = await askShare(ADDRESS, key);
			if (Math.abs(Date.now() + left * 1000 - state.get().until) > 2000) change({ until: Date.now() + left * 1000 });
			plan();
		} catch (error) {
			if (error instanceof ShareError && error.status === 401) over();
		}
	}
	const giveBack = (init?: RequestInit) => askShare(ADDRESS, key, "/end", {}, init);
	function ask(e: BeforeUnloadEvent) {
		if (unsent) e.preventDefault();
	}
	function leave() {
		void giveBack({ keepalive: true, signal: undefined }).catch(() => {});
	}
	window.addEventListener("beforeunload", ask);
	window.addEventListener("pagehide", leave);
	plan();

	return {
		document,
		writes,
		use: state.use,
		sync: {
			connect(store) {
				const now = follow(PULL_MS).connect(store);
				session = now;
				blocks = () => store.state.blocks;
				const stop = store.subscribeChanges(({ origin }) => {
					if (origin !== "remote" && origin !== "load") unsent = true;
				});
				now.subscribe((status) => {
					if (status === "synced" && !now.pending) unsent = false;
					if ((now.error as { status?: number } | null)?.status === 401) over();
					else if (status !== "syncing") change({ offline: status !== "synced" });
				});
				const destroy = now.destroy.bind(now);
				return Object.assign(now, {
					destroy() {
						stop();
						if (session === now) session = null;
						destroy();
					},
				});
			},
		},
		async end() {
			await session?.flush();
			await giveBack();
			unsent = false;
			over();
		},
	};
}

/** Going back to this page would show what was in it, also to somebody else. */
window.addEventListener("pageshow", (e) => {
	if (e.persisted) location.reload();
});
