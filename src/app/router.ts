import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import { createStore } from "../data/store";

export type Route =
	| { screen: "home" }
	/** The notes of a notebook, or all of them. */
	| { screen: "notes"; notebookId: string | null }
	/** Recently deleted. */
	| { screen: "deleted" }
	/** `fresh`: just started, the keyboard should come up. */
	| { screen: "note"; noteId: string; notebookId: string; fresh?: boolean }
	| { screen: "settings" }
	/** The user's own stickers. */
	| { screen: "stickers" };

/**
 * Pages lie on a stack, and one popover or dialog may lie on top. Both are
 * entries of the browser's history, so every way of going back does the same. The stack is in the entry:
 * it survives the system dropping the page while the app is in the background.
 */
export interface Overlay {
	id: number;
	node: ReactNode;
	/** Nothing below can be used until it is answered. */
	modal: boolean;
	/** Draws itself, outside the app's pages; called when the user goes back. */
	leave?: () => void;
}
interface Place {
	stack: Route[];
	overlay: Overlay | null;
	/** The last page went by hand; it needs no animation. */
	dragged: boolean;
}
interface Entry {
	stack: Route[];
	overlay?: true;
}

const saved = (history.state as Entry | null)?.stack;
const place = createStore<Place>({ stack: saved ?? [{ screen: "home" }], overlay: null, dragged: false });
history.replaceState({ stack: place.get().stack } satisfies Entry, "");
export const usePlace = place.use;

let afterClose: (() => void) | null = null;
let dragged = false;

window.addEventListener("popstate", (e) => {
	const entry = (e.state as Entry | null) ?? { stack: [{ screen: "home" }] };
	const { overlay } = place.get();
	place.set({ stack: entry.stack, overlay: entry.overlay ? overlay : null, dragged });
	dragged = false;
	if (!entry.overlay) overlay?.leave?.();
	const next = afterClose;
	afterClose = null;
	next?.();
});

export function push(route: Route) {
	(document.activeElement as HTMLElement | null)?.blur();
	const stack = [...place.get().stack, route];
	history.pushState({ stack } satisfies Entry, "");
	place.set({ stack, overlay: null, dragged: false });
}

export function back(options?: { dragged: boolean }) {
	if (place.get().stack.length < 2) return;
	dragged = options?.dragged ?? false;
	history.back();
}

/** Close what is open, or leave the page; false on the first page. */
export function goBack() {
	const { stack, overlay } = place.get();
	if (!overlay && stack.length < 2) return false;
	history.back();
	return true;
}

let overlays = 0;

/** Open a popover or dialog, or put another one in place of the open one. */
export function showOverlay(node: ReactNode, { modal = false } = {}) {
	const now = place.get();
	if (modal) (document.activeElement as HTMLElement | null)?.blur();
	if (!now.overlay) {
		history.pushState({ stack: now.stack, overlay: true } satisfies Entry, "");
	}
	place.set({ ...now, overlay: { id: overlays++, node, modal } });
}

/**
 * Something covers the screen that the app does not draw, such as a board:
 * going back leaves it. Returns what to call once it closed, in any way; that
 * says whether it was still there.
 */
export function coverScreen(leave: () => void) {
	const now = place.get();
	const id = overlays++;
	// Coming back from a page that was opened on top, the entry is still there.
	if (!now.overlay && !(history.state as Entry | null)?.overlay) {
		history.pushState({ stack: now.stack, overlay: true } satisfies Entry, "");
	}
	place.set({ ...now, overlay: { id, node: null, modal: false, leave } });
	return () => {
		const covered = place.get().overlay?.id === id;
		if (covered) closeOverlay();
		return covered;
	};
}

/** Whether a page is the one in front. */
export const InFront = createContext(true);

/**
 * A state of a page that going back leaves first, such as searching. A menu may
 * open and close meanwhile, and so may a page on top. Returns what leaves it.
 */
export function useMode(active: boolean, leave: () => void) {
	const front = useContext(InFront);
	const { overlay } = usePlace();
	const latest = useRef(leave);
	latest.current = leave;
	const uncover = useRef<(() => boolean) | null>(null);
	useEffect(() => {
		if (active && front && !overlay) uncover.current = coverScreen(() => latest.current());
	}, [active, front, overlay]);
	useEffect(() => {
		if (!active) return;
		return () => {
			// Left by the page itself: its entry goes too.
			uncover.current?.();
			uncover.current = null;
		};
	}, [active]);
	return () => {
		// After a choice in a menu there is nothing left to go back from.
		if (!uncover.current?.()) latest.current();
	};
}

/** Close it; `then` runs once it is gone. */
export function closeOverlay(then?: () => void) {
	if (!place.get().overlay) {
		then?.();
		return;
	}
	afterClose = then ?? null;
	history.back();
}
