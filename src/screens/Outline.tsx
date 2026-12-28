import { type Anchor, Icon, Popover } from "@yumg/float-glass/react";
import type { DocumentOutline } from "@yumg/yueditor/react";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { closeOverlay, showOverlay } from "../app/router";
import { createStore } from "../data/store";

/** From this width on, the outline has room beside a text of the usual width. */
const ROOM = 1256;

export const createOutline = () => createStore<DocumentOutline>({ headings: [], current: null });
export type OutlineStore = ReturnType<typeof createOutline>;
/** The title alone is no outline. */
export const hasOutline = (outline: OutlineStore) => outline.get().headings.length > 1;
/** Not told of each heading that comes into view. */
export const useHasOutline = (outline: OutlineStore) =>
	useSyncExternalStore(outline.subscribe, () => hasOutline(outline));

/** Whether the page is wide enough for the outline to stay beside the text, without what a panel takes of it. */
export function useOutlineRoom(page: RefObject<HTMLElement | null>, taken: number) {
	const [room, setRoom] = useState(false);
	useEffect(() => {
		const el = page.current;
		if (!el) return;
		const observer = new ResizeObserver(() => setRoom(el.clientWidth - taken >= ROOM));
		observer.observe(el);
		return () => observer.disconnect();
	}, [page, taken]);
	return room;
}

/** The headings that are folded, of any note, until the app closes. */
const folded = createStore<ReadonlySet<string>>(new Set());
function fold(id: string) {
	const next = new Set(folded.get());
	if (!next.delete(id)) next.add(id);
	folded.set(next);
}

/** What is left of the headings without those beneath a folded one, which is marked in their place. */
function rowsOf({ headings, current }: DocumentOutline, closed: ReadonlySet<string>) {
	const [first, ...rest] = headings;
	/** All is beneath the title: folding that would leave nothing. */
	const titled = rest.every(({ level }) => level > first?.level);
	const rows: { id: string; text: string; level: number; open?: boolean; marked: boolean }[] = [];
	let under = Number.POSITIVE_INFINITY;
	headings.forEach(({ id, text, level }, i) => {
		if (level > under) {
			if (id === current) rows[rows.length - 1].marked = true;
			return;
		}
		const parent = headings[i + 1]?.level > level && !(titled && i === 0);
		const open = parent ? !closed.has(id) : undefined;
		rows.push({ id, text: text || "没有文字的标题", level, open, marked: id === current });
		under = open === false ? level : Number.POSITIVE_INFINITY;
	});
	return rows;
}

function Headings({ outline, onGo }: { outline: OutlineStore; onGo(id: string): void }) {
	const rows = rowsOf(outline.use(), folded.use());
	const list = useRef<HTMLUListElement>(null);
	const top = Math.min(...rows.map(({ level }) => level));
	const marked = rows.find((row) => row.marked)?.id;
	useEffect(() => {
		// In a long outline, the one that is read stays in view.
		if (marked) list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
	}, [marked]);
	return (
		<ul ref={list} className="headings">
			{rows.map(({ id, level, text, open }) => (
				<li key={id} data-current={id === marked || undefined}>
					<button
						type="button"
						className="heading"
						style={{ paddingInlineStart: 12 + (level - top) * 14 }}
						aria-current={id === marked || undefined}
						title={text}
						onClick={() => onGo(id)}
					>
						{text}
					</button>
					{open === undefined ? null : (
						<button
							type="button"
							className="heading-fold"
							aria-expanded={open}
							aria-label={`${open ? "折叠" : "展开"}“${text}”`}
							title={open ? "折叠" : "展开"}
							onClick={() => fold(id)}
						>
							<Icon name="next" size={16} />
						</button>
					)}
				</li>
			))}
		</ul>
	);
}

/** Beside the text, until it is put away. */
export const OutlineIsland = (props: { outline: OutlineStore; onGo(id: string): void }) => (
	<nav className="ui-glass outline" aria-label="目录">
		<Headings {...props} />
	</nav>
);

/** Where there is no room for it. */
export function showOutline(anchor: Anchor, outline: OutlineStore, onGo: (id: string) => void) {
	showOverlay(
		<Popover anchor={anchor} label="目录">
			<Headings outline={outline} onGo={(id) => closeOverlay(() => onGo(id))} />
		</Popover>,
	);
}
