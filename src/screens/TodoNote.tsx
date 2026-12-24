import { BottomBar, Icon, Screen } from "@yumg/float-glass/react";
import { useDeferredValue, useMemo, useState } from "react";
import { usePage } from "../app/router";
import { useLibrary } from "../data/library";
import { findNotes } from "../data/search";
import { changeSettings, useSettings } from "../data/settings";
import { inboxOf } from "../editor/todo";
import { NoteList } from "./NoteList";

/** More than anybody looks through; a word finds it sooner. */
const MOST = 100;

/** Choose the note that new to-dos go into: those with to-dos first. */
export function TodoNote() {
	const { notes, notebooks } = useLibrary();
	const { todoNote } = useSettings();
	const { leave, onBack } = usePage();
	const [query, setQuery] = useState("");
	const words = useDeferredValue(query);
	const inbox = inboxOf(notes, todoNote);
	const groups = useMemo(() => {
		const found = findNotes(notes, words, null).map(({ note }) => note);
		const first = found.filter((note) => note.tasks?.length);
		const rest = found.filter((note) => !note.tasks?.length);
		return [
			{ label: "有待办的", notes: first.slice(0, MOST), more: first.length > MOST },
			{ label: "其他笔记", notes: rest.slice(0, MOST), more: rest.length > MOST },
		].filter((group) => group.notes.length);
	}, [notes, words]);
	return (
		<>
			<Screen title="待办存到" onBack={onBack}>
				{groups.length ? (
					<NoteList
						groups={groups}
						notebooks={notebooks}
						chosen={new Set(inbox && [inbox.id])}
						query={words}
						onOpen={({ id }) => {
							changeSettings({ todoNote: id });
							leave();
						}}
						actions={() => []}
					/>
				) : (
					<div className="empty">
						<p>{notes.length ? "没有找到，换个词试试" : "还没有笔记，添加第一条待办时会新建一篇"}</p>
					</div>
				)}
				{groups.some((group) => group.more) ? (
					<p className="ui-hint">每一组只列出前 {MOST} 篇，搜索可以找到其他的。</p>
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
