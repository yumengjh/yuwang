import { BottomBar, Icon, Screen } from "@yumg/float-glass/react";
import { useDeferredValue, useMemo, useState } from "react";
import { usePage } from "../app/router";
import { useLibrary } from "../data/library";
import { findNotes } from "../data/search";
import { changeSettings, useSettings } from "../data/settings";
import { inboxOf } from "../editor/todo";
import { startNoteOf } from "./Home";
import { NoteList } from "./NoteList";

/** More than anybody looks through; a word finds it sooner. */
const MOST = 100;

/** Choose the note that new to-dos go into, or the one that the app opens with. */
export function ChooseNote({ use }: { use: "todos" | "start" }) {
	const { notes, notebooks } = useLibrary();
	const settings = useSettings();
	const { leave, onBack } = usePage();
	const [query, setQuery] = useState("");
	const words = useDeferredValue(query);
	const forTodos = use === "todos";
	const chosen = forTodos ? inboxOf(notes, settings.todoNote) : startNoteOf(notes, settings);
	const groups = useMemo(() => {
		const found = findNotes(notes, words, null).map(({ note }) => note);
		if (!forTodos) return found.length ? [{ label: "", notes: found.slice(0, MOST), more: found.length > MOST }] : [];
		const first = found.filter((note) => note.tasks?.length);
		const rest = found.filter((note) => !note.tasks?.length);
		return [
			{ label: "有待办的", notes: first.slice(0, MOST), more: first.length > MOST },
			{ label: "其他笔记", notes: rest.slice(0, MOST), more: rest.length > MOST },
		].filter((group) => group.notes.length);
	}, [notes, words, forTodos]);
	return (
		<>
			<Screen title={forTodos ? "待办存到" : "打开时显示"} onBack={onBack}>
				{groups.length ? (
					<NoteList
						groups={groups}
						notebooks={notebooks}
						chosen={new Set(chosen && [chosen.id])}
						query={words}
						onOpen={({ id }) => {
							changeSettings(forTodos ? { todoNote: id } : { startPage: "note", startNote: id });
							leave();
						}}
						actions={() => []}
					/>
				) : (
					<div className="empty">
						<p>
							{notes.length
								? "没有找到，换个词试试"
								: forTodos
									? "还没有笔记，添加第一条待办时会新建一篇"
									: "还没有笔记，先写一篇"}
						</p>
					</div>
				)}
				{groups.some((group) => group.more) ? (
					<p className="ui-hint">{forTodos ? "每一组" : ""}只列出前 {MOST} 篇，搜索可以找到其他的。</p>
				) : null}
			</Screen>
			<BottomBar>
				<div className="ui-glass ui-search">
					<Icon name="search" size={20} />
					<input
						type="text"
						inputMode="search"
						enterKeyHint="search"
						autoComplete="off"
						autoCorrect="off"
						autoCapitalize="none"
						spellCheck={false}
						placeholder="搜索"
						aria-label="搜索笔记"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						onKeyDown={(e) => {
							// The results are there already: only the keyboard goes.
							if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
						}}
					/>
				</div>
			</BottomBar>
		</>
	);
}
