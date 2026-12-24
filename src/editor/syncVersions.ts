import type { VersionChanges, VersionEvent } from "@yumg/yueditor/react";
import { createVersionSync, HttpError, VaultError, type VaultKeys, type VersionSyncOptions } from "@yumg/yueditor/sync";
import { repository } from "../data/repository";
import { settings } from "../data/settings";
import { onOtherTab, tellTabs } from "../data/tabs";

/**
 * Versions are synced note by note: after one was saved or deleted here, and
 * when the history of a note opens. Until then those of other devices are only
 * on the server, and a phone is not filled with what nobody looks at.
 */

/** `erased`: with its note, for good. */
type Reason = "changed" | "erased";
/** Between tabs: something is due, or an open history has something to show. */
type Told = { noteId: string; due?: Reason; event?: VersionEvent };

const DUE = "due/";
const ALL = "versions-joined";
const AT_ONCE = 4;
const SOON_MS = 1000;

/** What is due; each time is an object of its own, to see whether it was once more meanwhile. */
const due = new Map<string, { reason: Reason }>();
let wake = () => {};

function add(noteId: string, reason: Reason) {
	if (due.get(noteId)?.reason !== "erased") due.set(noteId, { reason });
	wake();
}

/** The versions of this note have to be brought in step. Kept until that is done. */
export function versionsDue(noteId: string, reason: Reason = "changed") {
	if (!settings.get().syncServer) return;
	add(noteId, reason);
	repository.sync.set(DUE + noteId, due.get(noteId)?.reason).catch(console.error);
	tellTabs({ versions: { noteId, due: reason } satisfies Told });
}

const histories = new Map<string, Set<(event: VersionEvent) => void>>();
/** For the editor: what came for the versions of its note. */
export const versionChangesOf =
	(noteId: string): VersionChanges =>
	(listener) => {
		const all = histories.get(noteId) ?? new Set();
		histories.set(noteId, all.add(listener));
		return () => {
			all.delete(listener);
			if (!all.size && histories.get(noteId) === all) histories.delete(noteId);
		};
	};
const tell = (noteId: string, event: VersionEvent) => {
	for (const listener of [...(histories.get(noteId) ?? [])]) listener(event);
};

onOtherTab(({ versions }) => {
	if (!versions) return;
	const { noteId, due: reason, event } = versions as Told;
	if (event) tell(noteId, event);
	if (reason) add(noteId, reason);
});

export interface VersionsRunning {
	/** All that is due. Throws what went wrong. */
	sync(): Promise<void>;
	stop(): void;
}

/** `noteIds`: those whose versions here may never have been synced. `report`: how it stands. */
export function startVersions(options: {
	server: Pick<VersionSyncOptions, "url" | "headers">;
	keys: VaultKeys;
	noteIds(): Promise<string[]>;
	report(state: "syncing" | "synced" | "offline" | "error", error?: unknown): void;
}): VersionsRunning {
	const { syncVersions } = settings.get();
	const sync = createVersionSync({
		...options.server,
		keys: options.keys,
		store: repository.versions,
		state: repository.sync,
		read: (id) => repository.readDocument(id) as ReturnType<NonNullable<VersionSyncOptions["read"]>>,
		onChange(noteId, event) {
			tell(noteId, event);
			tellTabs({ versions: { noteId, event } satisfies Told });
		},
	});
	let stopped = false;
	/** Refused as it is: not again until it is due once more. */
	const refused = new WeakSet<object>();

	const reading = (async () => {
		for (const key of await repository.sync.keys())
			if (key.startsWith(DUE)) {
				const noteId = key.slice(DUE.length);
				if (!due.has(noteId)) due.set(noteId, { reason: (await repository.sync.get(key)) as Reason });
			}
		if (!syncVersions || (await repository.sync.get(ALL))) return;
		for (const noteId of await options.noteIds()) versionsDue(noteId);
		if (!stopped) await repository.sync.set(ALL, true);
	})();

	async function one(noteId: string, what: { reason: Reason }) {
		try {
			await (what.reason === "erased" ? sync.erase(noteId) : sync.sync(noteId));
		} catch (error) {
			const { status = 0 } = error as HttpError;
			if (error instanceof VaultError || (status >= 400 && status < 500 && status !== 401 && status !== 409))
				refused.add(what);
			throw error;
		}
		if (stopped || due.get(noteId) !== what) return;
		due.delete(noteId);
		await repository.sync.delete(DUE + noteId);
	}

	async function all() {
		await reading;
		/** `stop`: the others would not get through either. */
		const failed: { error?: unknown; stop?: boolean } = {};
		const next = () => {
			for (const [noteId, what] of due)
				if (!going.has(noteId) && !refused.has(what) && (syncVersions || what.reason === "erased")) return { noteId, what };
		};
		const going = new Set<string>();
		if (!next()) return;
		options.report("syncing");
		const work = async () => {
			for (let each = next(); each && !stopped && !failed.stop; each = next()) {
				const { noteId, what } = each;
				going.add(noteId);
				try {
					await one(noteId, what);
				} catch (error) {
					Object.assign(failed, { error, stop: !refused.has(what) });
				}
				going.delete(noteId);
			}
		};
		await Promise.all(Array.from({ length: AT_ONCE }, work));
		if (stopped) return;
		const { error } = failed;
		if (!error) return options.report("synced");
		options.report(error instanceof HttpError || error instanceof VaultError ? "error" : "offline", error);
		throw error;
	}

	let running: Promise<void> | null = null;
	const run = () => {
		running ??= all().finally(() => {
			running = null;
		});
		return running;
	};
	let timer = 0;
	const later = () => {
		window.clearTimeout(timer);
		timer = window.setTimeout(() => void run().catch(() => {}), SOON_MS);
	};
	wake = later;
	return {
		sync: run,
		stop() {
			stopped = true;
			window.clearTimeout(timer);
			if (wake === later) wake = () => {};
			sync.destroy();
		},
	};
}

/** No server any more. */
export const nothingDue = () => due.clear();
