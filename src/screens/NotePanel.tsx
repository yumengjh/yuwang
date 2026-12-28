import { from, Icon, IconButton, Popover, Segments } from "@yumg/float-glass/react";
import type { DocumentOutline } from "@yumg/yueditor/react";
import {
	type KeyboardEvent,
	type RefObject,
	useDeferredValue,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { closeOverlay, showOverlay } from "../app/router";
import { groupNotes } from "../data/dates";
import { emojiOf } from "../data/emoji";
import { useLibrary } from "../data/library";
import { findNotes, splitMatches } from "../data/search";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { createStore } from "../data/store";
import type { Note } from "../data/types";
import { withMod } from "../platform/keys";

/* What a note has at its left: its headings, and the other notes to go to. */

/** From this width on it stays beside the text, which moves over as far as it must (editor.css). */
const ROOM = 1060;
/** More than anybody looks through; a word finds it sooner. */
const MOST = 100;

/** Opened by its key to search: the notes, whichever was chosen last. */
const searching = createStore(false);

/** Before the editor told it, which is not the same as having no headings. */
const UNTOLD: DocumentOutline = { headings: [], current: null };
export const createOutline = () => createStore<DocumentOutline>(UNTOLD);
export type OutlineStore = ReturnType<typeof createOutline>;

/** Whether the page is wide enough for it to stay, without what a panel at the right takes. */
export function usePanelRoom(page: RefObject<HTMLElement | null>, taken: number) {
	const [room, setRoom] = useState(false);
	useLayoutEffect(() => {
		const el = page.current;
		if (!el) return;
		const look = () => setRoom(el.clientWidth - taken >= ROOM);
		look();
		const observer = new ResizeObserver(look);
		observer.observe(el);
		return () => observer.disconnect();
	}, [page, taken]);
	return room;
}

/** The text makes way by a margin (editor.css): it moves there with the panel, and is laid out only once. */
export function usePanelShift(page: RefObject<HTMLElement | null>, docked: boolean) {
	const was = useRef(docked);
	useLayoutEffect(() => {
		if (was.current === docked) return;
		was.current = docked;
		const el = page.current;
		const stage = el?.querySelector<HTMLElement>(".fo-stage");
		if (!el || !stage) return;
		const margin = (there: boolean) => {
			if (there) el.setAttribute("data-panel", "true");
			else el.removeAttribute("data-panel");
			return Number.parseFloat(getComputedStyle(stage).marginLeft) || 0;
		};
		const before = margin(!docked);
		const now = margin(docked);
		if (now === before) return;
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		// In the middle of what is left, it moves by half of that.
		stage.animate([{ transform: `translateX(${(before - now) / 2}px)` }, { transform: "none" }], {
			duration: 380,
			easing: getComputedStyle(stage).getPropertyValue("--ui-push").trim() || "ease",
		});
	}, [page, docked]);
}

interface Props {
	noteId: string;
	/** Where it is, or will be once something is written. */
	notebookId: string;
	/** None where there is nothing to go to, as in the source of a note. */
	outline: OutlineStore | null;
	onGo(blockId: string): void;
	onOpen(note: Note): void;
	onWrite(): void;
}

/** The note that is in front, for shortcuts. */
export const notePanel: { current: { toggle(): void; search(): void } | null } = { current: null };

/** Before it opens: what was chosen last is in the settings, as it is the app's own and of this device. */
export const toSearch = searching.set;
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

/* ------------------------------ headings ------------------------------ */

/** The headings that are folded, of any note, until the app closes. */
const folded = createStore<ReadonlySet<string>>(new Set());
function fold(ids: string[], close: boolean) {
	const next = new Set(folded.get());
	for (const id of ids) close ? next.add(id) : next.delete(id);
	folded.set(next);
}

interface HeadingRow {
	id: string;
	text: string;
	/** How many it lies beneath, whatever levels were left out. */
	depth: number;
	/** Undefined: nothing beneath it. */
	open?: boolean;
	marked: boolean;
}

/** All headings beneath the first: it is the title, and folding it would leave nothing. */
const isTitled = ([first, ...rest]: DocumentOutline["headings"]) =>
	rest.length > 0 && rest.every(({ level }) => level > first.level);
const parentsOf = (headings: DocumentOutline["headings"]) =>
	headings
		.filter(({ level }, i) => headings[i + 1]?.level > level && !(i === 0 && isTitled(headings)))
		.map(({ id }) => id);

/** What is left of the headings without those beneath a folded one, which is marked in their place. */
function rowsOf({ headings, current }: DocumentOutline, closed: ReadonlySet<string>) {
	const parents = new Set(parentsOf(headings));
	const titled = isTitled(headings);
	const rows: HeadingRow[] = [];
	const above: number[] = [];
	let under = Number.POSITIVE_INFINITY;
	headings.forEach(({ id, text, level }, i) => {
		while (above.length && above[above.length - 1] >= level) above.pop();
		// The title is above all of it: that needs no room.
		const depth = above.length - (titled && i ? 1 : 0);
		above.push(level);
		if (level > under) {
			if (id === current) rows[rows.length - 1].marked = true;
			return;
		}
		const open = parents.has(id) ? !closed.has(id) : undefined;
		rows.push({ id, text: text || "没有文字的标题", depth, open, marked: id === current });
		under = open === false ? level : Number.POSITIVE_INFINITY;
	});
	return rows;
}

function Headings({ outline, stays, onGo }: { outline: OutlineStore; stays: boolean; onGo(id: string): void }) {
	const now = outline.use();
	const closed = folded.use();
	const rows = useMemo(() => rowsOf(now, closed), [now, closed]);
	const list = useRef<HTMLDivElement>(null);
	const marked = rows.find((row) => row.marked)?.id;
	const seen = useRef(false);
	useLayoutEffect(() => {
		// In a long one, that which is read stays in view.
		if (!marked) return;
		reveal(list.current, !stays && !seen.current);
		seen.current = true;
	}, [marked, stays]);
	return (
		<div ref={list} className="panel-list">
			{now === UNTOLD ? null : now.headings.length > 1 ? (
				// The title alone is no outline.
				<ul>
					{rows.map(({ id, depth, text, open }, i) => (
						<li key={id} aria-current={id === marked || undefined} data-first={i === 0 || undefined}>
							<button
								type="button"
								className="panel-row"
								style={{ paddingInlineStart: 12 + Math.min(depth, 5) * 16 }}
								title={text}
								onClick={() => onGo(id)}
							>
								<span>{text}</span>
							</button>
							{open === undefined ? null : (
								<button
									type="button"
									className="panel-fold"
									aria-expanded={open}
									aria-label={`${open ? "折叠" : "展开"}“${text}”`}
									onClick={() => fold([id], open)}
								>
									<Icon name="next" size={16} />
								</button>
							)}
						</li>
					))}
				</ul>
			) : (
				<p className="panel-none">这篇还没有小标题。把一行设成标题，就会列在这里。</p>
			)}
		</div>
	);
}

const useParents = (outline: OutlineStore) => {
	const { headings } = useSyncExternalStore(outline.subscribe, outline.get);
	return useMemo(() => parentsOf(headings), [headings]);
};

/** Two arrows towards each other, or apart. */
const arrows = (d: string) => (
	<svg
		width={24}
		height={24}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="1.7"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d={d} />
	</svg>
);
const FOLD = arrows("m8 5 4 4 4-4M8 19l4-4 4 4");
const UNFOLD = arrows("m8 9 4-4 4 4M8 15l4 4 4-4");

function FoldAll({ outline }: { outline: OutlineStore }) {
	const parents = useParents(outline);
	const closed = folded.use();
	if (!parents.length) return null;
	const all = parents.every((id) => closed.has(id));
	return (
		<IconButton
			icon={all ? UNFOLD : FOLD}
			label={all ? "全部展开" : "全部折叠"}
			onClick={() => fold(parents, !all)}
		/>
	);
}

/* -------------------------------- notes ------------------------------- */

/** Notebooks that were opened or closed here, until the app closes; else only the one of the note is open. */
const books = createStore<ReadonlyMap<string, boolean>>(new Map());
const setBook = (id: string, open: boolean) => books.set(new Map(books.get()).set(id, open));
/** Where the list stood: choosing a note sets the page up anew, and it must not jump. */
let stood = 0;

function Notes({ noteId, notebookId, stays, onOpen }: Pick<Props, "noteId" | "notebookId" | "onOpen"> & { stays: boolean }) {
	const { notes, notebooks } = useLibrary();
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

/* -------------------------------- both -------------------------------- */

const TABS = [
	["outline", "目录"],
	["notes", "笔记"],
] as const;

function Content({ stays, ...props }: Props & { stays: boolean }) {
	const { outline } = props;
	const { panelTab } = useSettings();
	const toFind = searching.use();
	const shown = !outline || toFind ? "notes" : panelTab;
	const choose = (panelTab: Settings["panelTab"]) => {
		searching.set(false);
		changeSettings({ panelTab });
	};
	return (
		<>
			<div className="panel-head">
				{outline ? (
					<Segments label="目录或笔记" value={shown} options={TABS} onChange={choose} />
				) : (
					<strong>笔记</strong>
				)}
				{shown === "notes" ? (
					<IconButton icon="write" label="写笔记" onClick={props.onWrite} />
				) : outline ? (
					<FoldAll outline={outline} />
				) : null}
			</div>
			{shown === "outline" && outline ? (
				<Headings outline={outline} stays={stays} onGo={props.onGo} />
			) : (
				<Notes {...props} stays={stays} />
			)}
		</>
	);
}

/** As long as the popovers of the package take to go back into their button. */
const LEAVES = 260;

/**
 * Beside the text, until it is put away: out of its button and back, as a
 * popover, but nothing else closes it.
 */
export function DockedPanel({ open, button, ...props }: Props & { open: boolean; button: RefObject<HTMLElement | null> }) {
	const root = useRef<HTMLElement>(null);
	const [shown, setShown] = useState(open);
	/** At its full size. With another note it is so from the start; opened, it is small first. */
	const [up, setUp] = useState(open);
	if (open && !shown) setShown(true);
	useEffect(() => {
		if (open || !shown) return;
		const timer = window.setTimeout(() => setShown(false), LEAVES);
		return () => window.clearTimeout(timer);
	}, [open, shown]);
	useLayoutEffect(() => {
		const el = root.current;
		if (el && open !== up) {
			const from = button.current;
			const page = el.offsetParent?.getBoundingClientRect();
			if (from && page) {
				const { left, top, width, height } = from.getBoundingClientRect();
				const x = left + width / 2 - page.left - el.offsetLeft;
				const y = top + height / 2 - page.top - el.offsetTop;
				el.style.transformOrigin = `${x}px ${y}px`;
				el.style.setProperty("--from", `${Math.min(0.5, Math.max(0.16, width / el.offsetWidth))}`);
			}
			// How it is now has to be known, or there is no way to go.
			el.getBoundingClientRect();
		}
		setUp(open);
	}, [open, up, shown, button]);
	if (!shown) return null;
	return (
		<nav ref={root} className="ui-glass ui-popover note-panel" aria-label="目录和笔记" data-open={up || undefined} inert={!open}>
			<Content {...props} stays />
		</nav>
	);
}

/** Where there is no room for it: a popover, gone after a choice. */
function Over(props: Props) {
	useEffect(() => {
		// The key that opened it; Escape is the popover's own.
		const onKey = (e: globalThis.KeyboardEvent) => {
			if (e.code !== "Backslash" || !withMod(e)) return;
			e.preventDefault();
			closeOverlay();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	return (
		<nav className="note-over" aria-label="目录和笔记">
			<Content
				{...props}
				stays={false}
				onGo={(id) => closeOverlay(() => props.onGo(id))}
				onOpen={(note) => closeOverlay(() => props.onOpen(note))}
				onWrite={() => closeOverlay(props.onWrite)}
			/>
		</nav>
	);
}

export const showPanel = (button: HTMLElement, props: Props) =>
	showOverlay(
		<Popover anchor={from(button)} label="目录和笔记">
			<Over {...props} />
		</Popover>,
	);
