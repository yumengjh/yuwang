import { push } from "../app/router";
import { emojiOf } from "../data/emoji";
import { newId, useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import type { Notebook } from "../data/types";
import { Icon } from "../ui/Icon";
import { from } from "../ui/Overlay";
import { IconButton, Screen } from "../ui/Screen";
import { SwipeRow } from "../ui/SwipeRow";
import { askDeleteNotebook, editNotebook } from "./overlays";
import { Searchable } from "./Searchable";

/** Where a note goes that is not started inside a notebook. */
export function startingNotebook(notebooks: Notebook[], preferred: string | null) {
	return (notebooks.find((each) => each.id === preferred) ?? notebooks[0]).id;
}

export function Home() {
	const { notebooks, notes, deleted } = useLibrary();
	const { defaultNotebook } = useSettings();
	const counts = new Map<string, number>();
	for (const { notebookId } of notes) counts.set(notebookId, (counts.get(notebookId) ?? 0) + 1);
	const write = () =>
		push({ screen: "note", noteId: newId(), notebookId: startingNotebook(notebooks, defaultNotebook), fresh: true });
	return (
		<Searchable onWrite={write}>
			<Screen
				title="鱼忘"
				actions={<IconButton icon="settings" label="设置" onClick={() => push({ screen: "settings" })} />}
			>
				<div className="card with-icons">
					<button type="button" className="row" onClick={() => push({ screen: "notes", notebookId: null })}>
						<span className="row-icon">
							<Icon name="stack" />
						</span>
						<span className="row-label">全部笔记</span>
						<span className="row-value">{notes.length}</span>
						<Icon name="next" size={16} />
					</button>
				</div>
				<div className="heading">
					<h2>本子</h2>
					<IconButton icon="plus" label="新建本子" onClick={(button) => editNotebook(from(button), notebooks)} />
				</div>
				<div className="card with-icons">
					{notebooks.map((notebook) => {
						const count = counts.get(notebook.id) ?? 0;
						return (
							<SwipeRow
								key={notebook.id}
								label={notebook.name}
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
								<span className="row-icon">
									<span className="emoji">{emojiOf(notebook)}</span>
								</span>
								<span className="row-label">{notebook.name}</span>
								<span className="row-value">{count}</span>
								<Icon name="next" size={16} />
							</SwipeRow>
						);
					})}
				</div>
				{deleted.length ? (
					<div className="card with-icons apart">
						<button type="button" className="row" onClick={() => push({ screen: "deleted" })}>
							<span className="row-icon">
								<Icon name="trash" />
							</span>
							<span className="row-label">最近删除</span>
							<span className="row-value">{deleted.length}</span>
							<Icon name="next" size={16} />
						</button>
					</div>
				) : null}
			</Screen>
		</Searchable>
	);
}
