import type { Overlay as UiOverlay } from "@yumg/float-glass/react";
import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import { createStore } from "../data/store";
import { columnCount, useColumns } from "./columnCount";

export type Route =
	| { screen: "home" }
	/** The notes of a notebook, or all of them. */
	| { screen: "notes"; notebookId: string | null }
	/** The to-dos of all notes. */
	| { screen: "todos" }
	/** A timetable of a note, by itself. */
	| { screen: "timetable"; noteId: string; block: string }
	/** What rings at a time. */
	| { screen: "reminders" }
	/** Recently deleted. */
	| { screen: "deleted" }
	/** `fresh`: just started, the keyboard should come up. `at`: the block to show first. `show`: what an AI tool asks for in it, or what was changed. */
	| { screen: "note"; noteId: string; notebookId: string; fresh?: boolean; at?: string; show?: "review" | "records" }
	| { screen: "settings" }
	/** The user's own stickers. */
	| { screen: "stickers" }
	/** Where the pictures of notes are kept. */
	| { screen: "pictures" }
	| { screen: "managePictures" }
	/** Which note new to-dos go into, or the app opens with. */
	| { screen: "chooseNote"; use: "todos" | "start" }
	| { screen: "sync" }
	/** All there is, into a file and back. */
	| { screen: "exportData" }
	| { screen: "importData" }
	/** What AI tools ask for. */
	| { screen: "requests" }
	/** AI tools that may read the notes, or change them. */
	| { screen: "agents" }
	| { screen: "agent"; agentId: string };

/**
 * How deep each page lies. Where pages stand side by side, one takes the place
 * of another that is as deep, and of what lay on top of that.
 */
export const DEPTH: Record<Route["screen"], number> = {
	home: 0,
	notes: 1,
	todos: 1,
	deleted: 1,
	requests: 1,
	note: 2,
	timetable: 2,
	// Over a note: going back leads to it.
	settings: 3,
	stickers: 4,
	pictures: 4,
	managePictures: 4,
	reminders: 4,
	chooseNote: 4,
	sync: 4,
	exportData: 4,
	importData: 4,
	agents: 5,
	agent: 6,
};
/** A note is the same one in whichever way it was opened. */
export const sameRoute = (a: Route, b: Route) =>
	a.screen === "note" && b.screen === "note" ? a.noteId === b.noteId : JSON.stringify(a) === JSON.stringify(b);
const samePages = (a: Route[], b: Route[]) => a.length === b.length && a.every((route, i) => sameRoute(route, b[i]));

/**
 * Pages lie on a stack, and one popover or dialog may lie on top. Both are
 * entries of the browser's history, so every way of going back does the same.
 * The stack is in the entry: it survives the system dropping the page while the
 * app is in the background.
 */
export interface Overlay extends UiOverlay {
	/** Draws itself, outside the app's pages; called when the user goes back. */
	leave?: () => void;
	/** Only a state of a page, see `useMode`: the app works on as before. */
	mode?: boolean;
}
interface Place {
	stack: Route[];
	overlay: Overlay | null;
	/** The last page went by hand; it needs no animation. */
	dragged: boolean;
	/** The number of the entry this is. */
	at: number;
}
interface Entry {
	stack: Route[];
	/** Entries are numbered, to tell going back from going forward. */
	at: number;
	overlay?: true;
	/** Took the place of other pages: the entry before is not the page below. */
	jump?: true;
}

const saved = history.state as Entry | null;
const place = createStore<Place>({
	stack: saved?.stack ?? [{ screen: "home" }],
	overlay: null,
	dragged: false,
	at: saved?.at ?? 0,
});
history.replaceState({ stack: place.get().stack, at: place.get().at } satisfies Entry, "");
export const usePlace = place.use;

/** Add an entry on top of this one; returns its number. */
function add(entry: Omit<Entry, "at">) {
	const at = place.get().at + 1;
	history.pushState({ ...entry, at } satisfies Entry, "");
	return at;
}

let afterClose: (() => void) | null = null;
let dragged = false;
/** Going back from a page takes a moment; nothing may be added meanwhile. */
let goingBack = false;
/** What lies over the pages is closing, which takes the history a moment too. */
let closing = false;

window.addEventListener("popstate", (e) => {
	const entry = (e.state as Entry | null) ?? { stack: [{ screen: "home" }], at: 0 };
	const { overlay, stack, at } = place.get();
	goingBack = false;
	closing = false;
	// Safari and Chrome move the page along with the finger themselves.
	const moved = dragged || e.hasUAVisualTransition;
	place.set({ stack: entry.stack, overlay: entry.overlay ? overlay : null, dragged: moved, at: entry.at });
	dragged = false;
	if (!entry.overlay) overlay?.leave?.();
	const next = afterClose;
	afterClose = null;
	next?.();
	// What lay over the pages may be gone already, such as the versions of a note
	// after another one was chosen beside it. Its entry shows nothing new: go on.
	if (!overlay && samePages(stack, entry.stack))
		window.setTimeout(() => {
			if (place.get().at === entry.at && !place.get().overlay) history.go(entry.at < at ? -1 : 1);
		});
});

export function push(route: Route) {
	const { stack } = place.get();
	const beside = columnCount() > 1;
	const depth = DEPTH[route.screen];
	const below = beside ? stack.filter((each) => DEPTH[each.screen] < depth) : stack;
	// Open already, beside the list it was chosen from.
	const open = stack.find((each) => DEPTH[each.screen] === depth) ?? (depth === 1 ? ALL_NOTES : null);
	// Unless another page lies on it, such as the stickers on the settings: then it comes back.
	// A list has the note beside it; what is deeper than that lies on both.
	const covered = DEPTH[stack[stack.length - 1].screen] > Math.max(depth, DEPTH.note);
	if (beside && open && !covered && sameRoute(open, route)) return;
	(document.activeElement as HTMLElement | null)?.blur();
	enter([...below, route], below.length < stack.length);
}

/**
 * Another note in place of this one, on a phone as well: the button of the page
 * leads to the list still, and going back to the note before.
 */
export function swap(route: Route) {
	const { stack } = place.get();
	if (sameRoute(stack[stack.length - 1], route)) return;
	(document.activeElement as HTMLElement | null)?.blur();
	enter([...stack.filter((each) => DEPTH[each.screen] < DEPTH[route.screen]), route], true);
}

/** What is in front. */
export const topScreen = () => place.get().stack.at(-1)?.screen;

function enter(stack: Route[], jump: boolean) {
	const at = add({ stack, ...(jump ? { jump } : {}) });
	place.set({ stack, overlay: null, dragged: false, at });
}

/** The pages that are open, the last one in front. */
export const stackOf = () => place.get().stack;

/**
 * As the app opens: this page over the first one, where going back leads. Not
 * after the system dropped the page, or it was loaded again: then it goes on
 * where it was.
 */
export function begin(route: Route) {
	if (!saved && route.screen !== "home") enter([...place.get().stack, route], false);
}

/**
 * From outside the app, such as its widget: this page over the first one, in
 * place of all that was open.
 */
export function start(route: Route) {
	const { overlay } = place.get();
	(document.activeElement as HTMLElement | null)?.blur();
	enter([{ screen: "home" }, route], true);
	// What draws itself over the pages, such as a board, would stay.
	overlay?.leave?.();
}

export function back(options?: { dragged: boolean }) {
	const { stack, at } = place.get();
	if (stack.length < 2) return;
	if ((history.state as Entry | null)?.jump) {
		const rest = stack.slice(0, -1);
		history.replaceState({ stack: rest, at, jump: true } satisfies Entry, "");
		place.set({ stack: rest, overlay: null, dragged: options?.dragged ?? false, at });
		return;
	}
	dragged = options?.dragged ?? false;
	goingBack = true;
	history.back();
}

/** Leave a page: go back from it, or take it away from under the note beside it. */
export function leave(route: Route, options?: { dragged: boolean }) {
	const { stack } = place.get();
	const top = stack[stack.length - 1];
	if (sameRoute(top, route)) return back(options);
	const rest = stack.filter((each) => !sameRoute(each, route));
	if (rest.length < stack.length) enter(rest, true);
}

/** Close what is open, or leave the page; false on the first page. */
export function goBack() {
	const { stack, overlay } = place.get();
	if (!overlay && stack.length < 2) return false;
	history.back();
	return true;
}

/** Whether something lies over the pages that is to be dealt with first. */
export const isCovered = () => Boolean(place.get().overlay && !place.get().overlay?.mode);

let overlays = 0;

/** Open a popover or dialog, or put another one in place of the open one. */
export function showOverlay(node: ReactNode, { modal = false } = {}) {
	const now = place.get();
	if (modal) (document.activeElement as HTMLElement | null)?.blur();
	const at = now.overlay ? now.at : add({ stack: now.stack, overlay: true });
	place.set({ ...now, at, overlay: { id: overlays++, node, modal } });
}

/**
 * Something covers the screen that the app does not draw, such as a board:
 * going back leaves it. Returns what to call once it closed, in any way; that
 * says whether it was still there.
 */
export function coverScreen(leave: () => void, mode = false) {
	const now = place.get();
	const id = overlays++;
	// Coming back from a page that was opened on top, the entry is still there.
	const there = now.overlay || (history.state as Entry | null)?.overlay;
	const at = there ? now.at : add({ stack: now.stack, overlay: true });
	place.set({ ...now, at, overlay: { id, node: null, modal: false, leave, mode } });
	return () => {
		const covered = place.get().overlay?.id === id;
		if (covered) closeOverlay();
		return covered;
	};
}

interface Page {
	route: Route;
	/** The first of its column, with nothing to go back to. */
	first: boolean;
}
export const PageContext = createContext<Page>({ route: { screen: "home" }, first: true });

/** For a page: how to leave it, and the same for its button, where it has one. */
export function usePage() {
	const { route, first } = useContext(PageContext);
	const go = () => leave(route);
	return { leave: go, onBack: first ? undefined : go };
}

/** Whether another page covers this one. Beside each other they do not. */
export function useCovered() {
	const { route } = useContext(PageContext);
	const { stack } = usePlace();
	return useColumns() === 1 && !sameRoute(stack[stack.length - 1], route);
}

/** The list there is before one was chosen. */
export const ALL_NOTES: Route = { screen: "notes", notebookId: null };

/** What is open, to be marked in the lists beside or beneath it. On a phone nothing is. */
export function useBeside(): { note?: string; list?: Route } {
	const { stack } = usePlace();
	const columns = useColumns();
	if (columns === 1) return {};
	const note = stack.find((each) => each.screen === "note");
	return {
		note: note?.noteId,
		list: stack.find((each) => DEPTH[each.screen] === 1) ?? ALL_NOTES,
	};
}

/** Whether the note is open, here or under another page. */
export const isOpen = (noteId: string) =>
	place.get().stack.some((each) => each.screen === "note" && each.noteId === noteId);

/**
 * A state of a page that going back leaves first, such as searching. A menu may
 * open and close meanwhile, and so may a page on top or beside it, which going
 * back is about first. Returns what leaves it.
 */
export function useMode(active: boolean, leave: () => void) {
	const { overlay, at } = usePlace();
	const latest = useRef(leave);
	latest.current = leave;
	const uncover = useRef<(() => boolean) | null>(null);
	/** The number of its own entry; pages opened since then have higher ones. */
	const own = useRef(Number.POSITIVE_INFINITY);
	useEffect(() => {
		if (!active || overlay || goingBack || at > own.current) return;
		uncover.current = coverScreen(() => latest.current(), true);
		own.current = place.get().at;
	}, [active, overlay, at]);
	useEffect(() => {
		if (!active) return;
		return () => {
			// Left by the page itself: its entry goes too.
			uncover.current?.();
			uncover.current = null;
			own.current = Number.POSITIVE_INFINITY;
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
	closing = true;
	history.back();
}

/** After what is closing already has left the history: going on sooner, one would be taken back. */
export function whenClosed(then: () => void) {
	if (place.get().overlay) afterClose = then;
	else then();
}

/** The same where something else may lie over the page still, and stays: that is not waited for. */
export function onceClosed(then: () => void) {
	if (closing) afterClose = then;
	else then();
}
