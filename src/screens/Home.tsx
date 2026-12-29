import { from, Icon, IconButton, Screen, SwipeRow } from "@yumg/float-glass/react";
import { isInView } from "@yumg/yuetodo/tasks";
import { useColumns } from "../app/columnCount";
import { ALL_NOTES, push, type Route, useBeside } from "../app/router";
import { emojiOf } from "../data/emoji";
import { reopen } from "../data/guest";
import { findNotebook, newId, useLibrary } from "../data/library";
import { type Settings, useSettings } from "../data/settings";
import type { Note, Notebook } from "../data/types";
import { listedNotes } from "../editor/todo";
import { placesNow, useRequests } from "../editor/requests";
import { platform } from "../platform";
import { askDeleteNotebook, editNotebook } from "./overlays";
import { SPARK } from "./Requests";
import { Searchable } from "./Searchable";
import { COMPUTER } from "./Sharing";
import { useSyncing } from "./syncing";
import { LessonsRow } from "./Timetable";

/** Where a note goes that is not started inside a notebook. */
export function startingNotebook(notebooks: Notebook[], preferred: string | null) {
	return (findNotebook(preferred) ?? notebooks[0]).id;
}

/** A new note that is not started inside a notebook. */
export const newNote = (notebooks: Notebook[], preferred: string | null): Route => ({
	screen: "note",
	noteId: newId(),
	notebookId: startingNotebook(notebooks, preferred),
	fresh: true,
});

/** The note chosen for the app to open with; none once it is deleted. */
export const startNoteOf = (notes: Note[], { startPage, startNote }: Settings) =>
	startPage === "note" ? notes.find((note) => note.id === startNote) : undefined;

/** What the app opens with; the first page where what was chosen is gone. */
export function startRoute(notes: Note[], settings: Settings): Route {
	const { startPage, startNotebook } = settings;
	const note = startNoteOf(notes, settings);
	if (note) return { screen: "note", noteId: note.id, notebookId: note.notebookId };
	const notebook = startPage === "notebook" && findNotebook(startNotebook);
	if (notebook) return { screen: "notes", notebookId: notebook.id };
	return startPage === "notes" ? ALL_NOTES : { screen: "home" };
}

export function Home() {
	const { notebooks, notes, deleted } = useLibrary();
	const { defaultNotebook, syncServer, todoNote } = useSettings();
	const columns = useColumns();
	const { list } = useBeside();
	const { byHand, askAndTell } = useSyncing();
	const counts = new Map<string, number>();
	for (const { notebookId } of notes) counts.set(notebookId, (counts.get(notebookId) ?? 0) + 1);
	let toDo = 0;
	for (const { tasks } of listedNotes(notes, notebooks, todoNote))
		for (const task of tasks ?? []) if (!task.checked && isInView(task, "all")) toDo++;
	const { others, done } = useRequests();
	const asked = others.length + placesNow();
	const write = () => push(newNote(notebooks, defaultNotebook));
	const shown = list?.screen === "notes" ? (findNotebook(list.notebookId)?.id ?? null) : undefined;
	const isShown = (notebookId: string | null) => shown === notebookId || undefined;
	const page = (
			<Screen
				title="鱼忘"
				bare
				actions={
					<>
						{byHand ? <IconButton icon="sync" label="立即同步" onClick={() => void askAndTell()} /> : null}
						<IconButton icon="settings" label="设置" onClick={() => push({ screen: "settings" })} />
					</>
				}
			>
				<div className="ui-card ui-with-icons">
					<button
						type="button"
						className="ui-row"
						aria-current={isShown(null)}
						onClick={() => push({ screen: "notes", notebookId: null })}
					>
						<span className="ui-row-icon">
							<Icon name="stack" />
						</span>
						<span className="ui-row-label">全部笔记</span>
						<span className="ui-row-value">{notes.length}</span>
						<Icon name="next" size={16} />
					</button>
					<button
						type="button"
						className="ui-row"
						aria-current={list?.screen === "todos" || undefined}
						onClick={() => push({ screen: "todos" })}
					>
						<span className="ui-row-icon">
							<Icon name="select" />
						</span>
						<span className="ui-row-label">待办</span>
						<span className="ui-row-value">{toDo}</span>
						<Icon name="next" size={16} />
					</button>
					<LessonsRow />
					{asked || done.length ? (
						<button
							type="button"
							className="ui-row"
							aria-current={list?.screen === "requests" || undefined}
							onClick={() => push({ screen: "requests" })}
						>
							<span className="ui-row-icon">{SPARK}</span>
							<span className="ui-row-label">AI 的请求</span>
							<span className="ui-row-value">{asked || ""}</span>
							<Icon name="next" size={16} />
						</button>
					) : null}
				</div>
				<div className="ui-heading-row">
					<h2 className="ui-heading">本子</h2>
					<IconButton icon="plus" label="新建本子" onClick={(button) => editNotebook(from(button), notebooks)} />
				</div>
				<div className="ui-card ui-with-icons">
					{notebooks.map((notebook) => {
						const count = counts.get(notebook.id) ?? 0;
						return (
							<SwipeRow
								key={notebook.id}
								label={notebook.name}
								current={isShown(notebook.id)}
								onClick={() => push({ screen: "notes", notebookId: notebook.id })}
								actions={[
									{
										icon: "edit",
										label: "编辑…",
										short: "编辑",
										opens: true,
										run: (anchor) => editNotebook(anchor, notebooks, notebook),
									},
									{
										icon: "trash",
										label: "删除…",
										short: "删除",
										danger: true,
										opens: true,
										// Notes need a place: the last one stays.
										disabled: notebooks.length < 2,
										run: () => askDeleteNotebook(notebook, count),
									},
								]}
							>
								<span className="ui-row-icon">
									<span className="ui-emoji">{emojiOf(notebook)}</span>
								</span>
								<span className="ui-row-label">{notebook.name}</span>
								<span className="ui-row-value">{count}</span>
								<Icon name="next" size={16} />
							</SwipeRow>
						);
					})}
				</div>
				{platform.visits && !syncServer && !notes.length && !deleted.length ? (
					<>
						<div className="ui-card ui-with-icons ui-apart">
							<button type="button" className="ui-row" onClick={() => reopen(true)}>
								<span className="ui-row-icon">{COMPUTER}</span>
								<span className="ui-row-label">输入配对码</span>
								<Icon name="next" size={16} />
							</button>
						</div>
						<p className="ui-hint">在这台电脑上写手机里的一篇笔记，写完不留下内容。</p>
					</>
				) : null}
				{deleted.length ? (
					<div className="ui-card ui-with-icons ui-apart">
						<button
							type="button"
							className="ui-row"
							aria-current={list?.screen === "deleted" || undefined}
							onClick={() => push({ screen: "deleted" })}
						>
							<span className="ui-row-icon">
								<Icon name="trash" />
							</span>
							<span className="ui-row-label">最近删除</span>
							<span className="ui-row-value">{deleted.length}</span>
							<Icon name="next" size={16} />
						</button>
					</div>
				) : null}
			</Screen>
	);
	// Beside a list of notes, searching and writing are there.
	return columns > 1 ? page : <Searchable onWrite={write}>{page}</Searchable>;
}
