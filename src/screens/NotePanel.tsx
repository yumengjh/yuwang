import { iconSvg } from "@yumg/float-glass";
import { Icon, IconButton } from "@yumg/float-glass/react";
import { type OutlineOptions, outlinePlugin } from "@yumg/yueoutline";
import { type KeyboardEvent, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { onceClosed } from "../app/router";
import { groupNotes } from "../data/dates";
import { emojiOf } from "../data/emoji";
import { useLibrary } from "../data/library";
import { findNotes, splitMatches } from "../data/search";
import { changeSettings, settings, useSettings } from "../data/settings";
import { createStore } from "../data/store";
import type { Note } from "../data/types";

/*
 * What a note has beside it: its headings, and the other notes to go to. Where
 * they are, and how they open, is the plugin's; the list of notes is made here.
 */

/** More than anybody looks through; a word finds it sooner. */
const MOST = 100;

/** The note that is in front, for shortcuts. */
export const notePanel: { current: { toggle(): void; search(): void } | null } = { current: null };

/** Its panel is being opened: the field is there in a moment. */
export const focusSearch = () =>
	requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".panel-search input")?.focus());

/** Brings a row into view without moving anything but its list. */
function reveal(list: HTMLElement | null, middle: boolean) {
	const row = list?.querySelector<HTMLElement>("[aria-current]");
	if (!list || !row) return;
	const top = row.offsetTop;
	const bottom = top + row.offsetHeight;
	if (middle) list.scrollTop = (top + bottom - list.clientHeight) / 2;
	else if (top < list.scrollTop) list.scrollTop = top - 8;
	else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom + 8 - list.clientHeight;
}

/* -------------------------------- notes ------------------------------- */

/** Notebooks that were opened or closed here, until the app closes; else only the one of the note is open. */
const books = createStore<ReadonlyMap<string, boolean>>(new Map());
const setBook = (id: string, open: boolean) => books.set(new Map(books.get()).set(id, open));
/** Where the list stood: choosing a note sets the page up anew, and it must not jump. */
let stood = 0;

interface NotesProps {
	noteId: string;
	/** Where it will be, once something is written. */
	notebookId: string;
	/** Beside the text, for as long as one wants. */
	stays: boolean;
	onOpen(note: Note): void;
}

function Notes({ noteId, notebookId: begunIn, stays, onOpen }: NotesProps) {
	const { notes, notebooks } = useLibrary();
	const notebookId = notes.find(({ id }) => id === noteId)?.notebookId ?? begunIn;
	const { sort } = useSettings();
	const chosen = books.use();
	const [query, setQuery] = useState("");
	const words = useDeferredValue(query);
	const list = useRef<HTMLDivElement>(null);
	const inBook = useMemo(() => {
		const all = new Map<string, Note[]>(notebooks.map(({ id }) => [id, []]));
		for (const group of groupNotes(notes, { sort, groupByDate: false, view: "list" }))
			for (const note of group.notes) all.get(note.notebookId)?.push(note);
		return all;
	}, [notes, notebooks, sort]);
	const found = useMemo(() => (words.trim() ? findNotes(notes, words, null) : null), [notes, words]);
	useLayoutEffect(() => {
		if (stays && list.current) list.current.scrollTop = stood;
		reveal(list.current, !stays);
	}, [stays]);
	const open = (note: Note) => {
		// It would close, now that another one has the note that is open.
		setBook(notebookId, books.get().get(notebookId) ?? true);
		onOpen(note);
	};
	const rowOf = (note: Note, line?: string) => (
		<li key={note.id} aria-current={note.id === noteId || undefined}>
			<button type="button" className="panel-row" data-in={line === undefined || undefined} title={note.title} onClick={() => open(note)}>
				<span>{line === undefined ? note.title : <Marked text={note.title} query={words} />}</span>
				{line === undefined ? null : (
					<small>
						<Marked text={line} query={words} />
					</small>
				)}
			</button>
			{note.pinned && line === undefined ? (
				<i className="panel-pin">
					<Icon name="pin" size={16} />
				</i>
			) : null}
		</li>
	);
	/** From the field into what was found, and through the rows. */
	const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
		if (e.nativeEvent.isComposing) return;
		const rows = [...(list.current?.querySelectorAll<HTMLElement>(".panel-row") ?? [])];
		const at = rows.indexOf(document.activeElement as HTMLElement);
		const inField = e.target instanceof HTMLInputElement;
		if (e.key === "Enter" && inField) {
			if (found?.length) rows[0]?.click();
			return;
		}
		const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
		if (!step) return;
		e.preventDefault();
		if (at + step < 0) e.currentTarget.querySelector("input")?.focus();
		else rows[at + step]?.focus();
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: what is in it can be reached with Tab as well
		<div className="panel-notes" onKeyDown={onKeyDown}>
			<label className="panel-search">
				<Icon name="search" size={18} />
				<input
					type="text"
					inputMode="search"
					enterKeyHint="search"
					autoComplete="off"
					autoCorrect="off"
					autoCapitalize="none"
					spellCheck={false}
					placeholder="搜索所有笔记"
					aria-label="搜索所有笔记"
					value={query}
					onChange={(e) => setQuery(e.target.value)}
				/>
			</label>
			<div
				ref={list}
				className="panel-list"
				onScroll={(e) => {
					if (!found) stood = e.currentTarget.scrollTop;
				}}
				// Looking through them: the keyboard makes room.
				onTouchMove={() => (document.activeElement as HTMLElement | null)?.blur()}
			>
				{found ? (
					found.length ? (
						<ul>
							{found.slice(0, MOST).map(({ note, line }) => {
								const home = notebooks.find(({ id }) => id === note.notebookId);
								return rowOf(note, [home?.name, line].filter(Boolean).join(" · "));
							})}
						</ul>
					) : (
						<p className="panel-none">没有找到，换个词试试</p>
					)
				) : (
					notebooks.map((notebook) => {
						const inside = inBook.get(notebook.id) ?? [];
						const isOpen = chosen.get(notebook.id) ?? notebook.id === notebookId;
						// The one that is open is always among them.
						const most = Math.max(MOST, inside.findIndex(({ id }) => id === noteId) + 1);
						return (
							<section key={notebook.id}>
								<button
									type="button"
									className="panel-row panel-book"
									aria-expanded={isOpen}
									onClick={() => setBook(notebook.id, !isOpen)}
								>
									<i className="ui-emoji">{emojiOf(notebook)}</i>
									<span>{notebook.name}</span>
									<small>{inside.length}</small>
									<Icon name="next" size={16} />
								</button>
								{isOpen ? (
									inside.length ? (
										<ul>{inside.slice(0, most).map((note) => rowOf(note))}</ul>
									) : (
										<p className="panel-none">这里还没有笔记</p>
									)
								) : null}
								{isOpen && inside.length > most ? (
									<p className="panel-none">还有 {inside.length - most} 篇，用上面的搜索找</p>
								) : null}
							</section>
						);
					})
				)}
			</div>
		</div>
	);
}

const Marked = ({ text, query }: { text: string; query: string }) =>
	splitMatches(text, query).map((piece, i) =>
		// biome-ignore lint/suspicious/noArrayIndexKey: pieces have no other name
		i % 2 ? <mark key={i}>{piece}</mark> : piece,
	);

/** From this width on there is room for it beside the text: see `fit()` of the plugin. */
const ROOM = 1056;
export const hasPanelRoom = (page: HTMLElement | null) => !!page && page.clientWidth >= ROOM;

/**
 * In the place of the plugin's, while there is no text that it could be beside:
 * going from note to note it would be gone for as long as the next one loads.
 */
export const WaitingPanel = ({ onWrite, ...notes }: Omit<NotesProps, "stays"> & { onWrite(): void }) => (
	<aside className="ui-glass panel-waits" aria-label="笔记">
		<div className="panel-head">
			<strong>笔记</strong>
			<IconButton icon="write" label="写笔记" onClick={onWrite} />
		</div>
		<Notes {...notes} stays />
	</aside>
);

/* ------------------------------- plugin ------------------------------- */

/** What its button is for, and whether that is open. */
export type PanelButton = Parameters<NonNullable<OutlineOptions["onButton"]>>[0];

export interface PanelHost {
	noteId: string;
	notebookId: string;
	onOpen(note: Note): void;
	onWrite(): void;
	/** The drawer is open, and what closes it; null: not any more. */
	onDrawer(close: (() => void) | null): void;
	onButton(button: PanelButton): void;
}

/** What is chosen is the app's own and of this device: the settings have it, by other names. */
const prefs: OutlineOptions["prefs"] = {
	get() {
		const { outlineView, drawerSide, panelOpen, panelTab } = settings.get();
		return { outline: outlineView, drawer: drawerSide, pages: panelOpen, page: panelTab };
	},
	set({ outline, drawer, pages, page }) {
		changeSettings({
			...(outline && { outlineView: outline }),
			...(drawer && { drawerSide: drawer }),
			...(pages === undefined ? null : { panelOpen: pages }),
			...(page && { panelTab: page === "notes" ? "notes" : "outline" }),
		});
	},
	subscribe: settings.subscribe,
};

/** The headings that are folded, of any note, until the app closes. */
const folded = new Set<string>();

/** For one note. The button for it is among those of the page, which calls `toggle`. */
export function createNotePanel(host: () => PanelHost) {
	/** What closes leaves the history first: going on sooner, the other note would be taken back. */
	const after = (close: () => Promise<void>, then: () => void) => void close().then(() => onceClosed(then));
	return outlinePlugin({
		button: false,
		prefs,
		folded,
		onDrawer: (close) => host().onDrawer(close),
		onButton: (button) => host().onButton(button),
		pages: [
			{
				key: "notes",
				title: "笔记",
				action: { icon: iconSvg("write"), label: "写笔记", run: ({ close }) => after(close, () => host().onWrite()) },
				render(element, { where, close }) {
					const root = createRoot(element);
					const { noteId, notebookId } = host();
					// Before it is seen, but not within an effect of the editor, which opens it there.
					queueMicrotask(() =>
						flushSync(() =>
							root.render(
								<Notes
									noteId={noteId}
									notebookId={notebookId}
									stays={where === "panel"}
									onOpen={(note) => after(close, () => host().onOpen(note))}
								/>,
							),
						),
					);
					return () => window.setTimeout(() => root.unmount());
				},
			},
		],
	});
}
export type NotePanelPlugin = ReturnType<typeof createNotePanel>;
