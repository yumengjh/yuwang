import { push } from "../app/router";
import { newId, useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import type { Notebook } from "../data/types";
import { Icon } from "../ui/Icon";
import { IconButton, Screen } from "../ui/Screen";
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
	return (
		<Screen
			title="鱼忘录"
			actions={<IconButton icon="settings" label="设置" onClick={() => push({ screen: "settings" })} />}
			footer={
				<>
					<IconButton icon="addBook" label="新建本子" onClick={() => editNotebook(notebooks)} />
					<IconButton
						icon="write"
						label="写笔记"
						strong
						onClick={() =>
							push({
								screen: "note",
								noteId: newId(),
								notebookId: startingNotebook(notebooks, defaultNotebook),
								fresh: true,
							})
						}
					/>
				</>
			}
		>
			<div className="card">
				<button type="button" className="row" onClick={() => push({ screen: "notes", notebookId: null })}>
					<span className="tile" data-color="gray">
						<Icon name="stack" size={20} />
					</span>
					<span className="row-label">全部笔记</span>
					<span className="row-value">{notes.length}</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			<h2>本子</h2>
			<div className="card">
				{notebooks.map((notebook) => {
					const count = counts.get(notebook.id) ?? 0;
					return (
						<SwipeRow
							key={notebook.id}
							onClick={() => push({ screen: "notes", notebookId: notebook.id })}
							actions={[
								{ icon: "edit", label: "编辑", run: () => editNotebook(notebooks, notebook) },
								{ icon: "trash", label: "删除", danger: true, run: () => askDeleteNotebook(notebooks, notebook, count) },
							]}
						>
							<span className="tile" data-color={notebook.color}>
								<Icon name="book" size={20} />
							</span>
							<span className="row-label">{notebook.name}</span>
							<span className="row-value">{count}</span>
							<Icon name="next" size={16} />
						</SwipeRow>
					);
				})}
			</div>
		</Screen>
	);
}
