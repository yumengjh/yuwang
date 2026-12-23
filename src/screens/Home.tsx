import { push } from "../app/router";
import { newId, useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import type { Notebook } from "../data/types";
import { Icon } from "../ui/Icon";
import { from } from "../ui/Overlay";
import { IconButton, Screen, WriteButton } from "../ui/Screen";
import { SwipeRow } from "../ui/SwipeRow";
import { askDeleteNotebook, editNotebook } from "./overlays";

/** Where a note goes that is not started inside a notebook. */
export function startingNotebook(notebooks: Notebook[], preferred: string | null) {
	return (notebooks.find((each) => each.id === preferred) ?? notebooks[0]).id;
}

export function Home() {
	const { notebooks, notes } = useLibrary();
	const { defaultNotebook } = useSettings();
	const counts = new Map<string, number>();
	for (const { notebookId } of notes) counts.set(notebookId, (counts.get(notebookId) ?? 0) + 1);
	const write = () =>
		push({ screen: "note", noteId: newId(), notebookId: startingNotebook(notebooks, defaultNotebook), fresh: true });
	return (
		<>
			<Screen
				title="鱼忘录"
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
									<i className="cover" data-color={notebook.color} />
								</span>
								<span className="row-label">{notebook.name}</span>
								<span className="row-value">{count}</span>
								<Icon name="next" size={16} />
							</SwipeRow>
						);
					})}
				</div>
			</Screen>
			<WriteButton onClick={write} />
		</>
	);
}
