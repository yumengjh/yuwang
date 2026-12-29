import { type ReactNode, useDeferredValue, useMemo, useRef, useState } from "react";
import { BottomBar, Icon, IconButton, type IconName, Segments } from "@yumg/float-glass/react";
import { push, useBeside, useMode } from "../app/router";
import { useLibrary } from "../data/library";
import { findNotes } from "../data/search";
import { NOTE_PARTS, type Notebook, type NotePart } from "../data/types";
import { NoteList } from "./NoteList";
import { noteActions, pinAction } from "./overlays";

const PARTS: Record<NotePart, string> = { todo: "待办", timetable: "课程表", image: "图片", board: "画板", attachment: "附件" };
/** More than anybody looks through; another word finds it sooner. */
const MOST = 100;
/** Shown before anything is asked for. */
const RECENT = 5;

/**
 * A page with the search field and the write button at the bottom. Searching
 * covers the page with what was found, and leaves it as it was.
 */
export function Searchable(props: {
	notebook?: Notebook;
	onWrite(): void;
	/** Something else to do at the bottom, for a while. */
	bar?: ReactNode;
	children: ReactNode;
}) {
	const [query, setQuery] = useState<string | null>(null);
	const input = useRef<HTMLInputElement>(null);
	const searching = query !== null;
	const leave = useMode(searching, () => {
		input.current?.blur();
		setQuery(null);
	});
	return (
		<>
			<div className="under-search" inert={searching}>
				{props.children}
			</div>
			{searching ? <Results query={query} notebook={props.notebook} /> : null}
			{props.bar ?? (
			<BottomBar>
				<div className="ui-glass ui-search">
					<Icon name="search" size={20} />
					<input
						ref={input}
						type="text"
						inputMode="search"
						enterKeyHint="search"
						autoComplete="off"
						autoCorrect="off"
						autoCapitalize="none"
						spellCheck={false}
						placeholder="搜索"
						aria-label="搜索笔记"
						value={query ?? ""}
						onFocus={() => setQuery((now) => now ?? "")}
						onChange={(e) => setQuery(e.target.value)}
						onKeyDown={(e) => {
							if (e.nativeEvent.isComposing) return;
							// The results are there already: only the keyboard goes.
							if (e.key === "Enter") e.currentTarget.blur();
							if (e.key === "Escape") leave();
						}}
					/>
				</div>
				{searching ? (
					<div className="ui-glass ui-round">
						<IconButton icon="close" label="结束搜索" onClick={leave} />
					</div>
				) : (
					<button type="button" className="ui-done ui-round" aria-label="写笔记" title="写笔记" onClick={props.onWrite}>
						<Icon name="write" size={24} />
					</button>
				)}
			</BottomBar>
			)}
		</>
	);
}

function Results({ query, notebook }: { query: string; notebook?: Notebook }) {
	const { notes, notebooks } = useLibrary();
	const beside = useBeside();
	const [part, setPart] = useState<NotePart | null>(null);
	const [everywhere, setEverywhere] = useState(!notebook);
	const words = useDeferredValue(query);
	const inside = useMemo(
		() => (everywhere ? notes : notes.filter((note) => note.notebookId === notebook?.id)),
		[everywhere, notes, notebook?.id],
	);
	const asked = Boolean(words.trim() || part);
	const found = useMemo(() => {
		const all = findNotes(inside, words, part);
		return asked ? all : all.slice(0, RECENT);
	}, [asked, inside, words, part]);
	const lines = new Map(found.map(({ note, line }) => [note.id, line]));
	const parts = NOTE_PARTS.filter((each) => each === part || inside.some((note) => note.has?.includes(each)));
	return (
		<main
			className="ui-scroll results"
			aria-label="搜索结果"
			// Looking through what was found: the keyboard makes room.
			onTouchMove={() => (document.activeElement as HTMLElement | null)?.blur()}
		>
			{notebook ? (
				<Segments
					label="搜索范围"
					value={everywhere ? "all" : "here"}
					options={[["here", notebook.name], ["all", "全部笔记"]] as const}
					onChange={(next) => setEverywhere(next === "all")}
				/>
			) : null}
			{parts.length ? (
				<div className="ui-chips" role="group" aria-label="只看包含这些内容的笔记">
					{parts.map((each) => (
						<button
							key={each}
							type="button"
							aria-pressed={each === part}
							// Typing goes on.
							onMouseDown={(e) => e.preventDefault()}
							onClick={() => setPart(each === part ? null : each)}
						>
							<Icon name={PART_ICONS[each]} size={18} />
							{PARTS[each]}
						</button>
					))}
				</div>
			) : null}
			<h2 className="ui-heading" role="status">
				{!asked ? (found.length ? "最近" : "还没有笔记") : found.length ? `找到 ${found.length} 篇` : "没有找到，换个词试试"}
			</h2>
			{found.length ? (
				<NoteList
					groups={[{ label: "", notes: found.slice(0, MOST).map(({ note }) => note) }]}
					notebooks={everywhere ? notebooks : undefined}
					current={beside.note}
					query={words}
					line={(note) => lines.get(note.id) ?? ""}
					onOpen={(note) => push({ screen: "note", noteId: note.id, notebookId: note.notebookId })}
					actions={(note) => noteActions(note, notebooks)}
					lead={pinAction}
				/>
			) : null}
			{found.length > MOST ? <p className="ui-hint">只列出前 {MOST} 篇，多写几个字可以缩小范围。</p> : null}
		</main>
	);
}

const PART_ICONS: Record<NotePart, IconName> = { todo: "select", timetable: "calendar", image: "image", board: "scribble", attachment: "clip" };
