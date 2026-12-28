import { GUEST } from "./guest";
import type { KeptRecord } from "./types";

/**
 * In a browser the app may be open in several tabs, all with the same notes.
 * Each says what it wrote, or an old copy in one tab would replace what was
 * written in another.
 */
interface Written {
	/** The note whose text changed, if one did. */
	noteId?: string;
	/** Not notes, but stickers. */
	stickers?: boolean;
	/** About versions: only src/editor/syncVersions.ts knows what it says. */
	versions?: unknown;
	/** Not notes, but what was accepted and rejected in them. */
	records?: boolean;
	/** Not notes, but what AI tools ask for. */
	requests?: boolean;
	/** Not notes, but what plugins of the editor keep: as it is now. */
	kept?: KeptRecord[];
	/** Not notes, but which ones are open on another computer. */
	shares?: boolean;
}

const channel = GUEST || typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("yuwanglu");

export type { Written };
export const tellTabs = (written: Written) => channel?.postMessage(written);
export const onOtherTab = (listener: (written: Written) => void) =>
	channel?.addEventListener("message", (e: MessageEvent<Written>) => listener(e.data));
