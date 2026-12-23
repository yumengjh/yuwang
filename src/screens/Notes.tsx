import { back, push, showOverlay } from "../app/router";
import { groupNotes, shortDate } from "../data/dates";
import { deleteNote, newId, useLibrary } from "../data/library";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { type Choice, Sheet } from "../ui/Overlay";
import { IconButton, Screen } from "../ui/Screen";
import { SwipeRow } from "../ui/SwipeRow";
import { startingNotebook } from "./Home";
import { askDeleteNotebook, askMoveNote, editNotebook } from "./overlays";

export const SORTS: Record<Settings["sort"], string> = { updated: "修改时间", created: "创建时间", title: "标题" };

export function pickSort(current: Settings["sort"]) {
	showOverlay(
		<Sheet
			title="排序方式"
			choices={(Object.keys(SORTS) as Settings["sort"][]).map((sort) => ({
				label: SORTS[sort],
				on: sort === current,
				run: () => changeSettings({ sort }),
			}))}
		/>,
	);
}

export function Notes({ notebookId }: { notebookId: string | null }) {
	const { notebooks, notes } = useLibrary();
	const { sort, defaultNotebook } = useSettings();
	const notebook = notebooks.find((each) => each.id === notebookId);
	const inside = notebookId ? notes.filter((note) => note.notebookId === notebookId) : notes;
	const title = notebook?.name ?? (notebookId ? "" : "全部笔记");

	const menu = () => {
		const choices: Choice[] = [{ label: "排序方式", icon: "sort", stays: true, run: () => pickSort(sort) }];
		if (notebook)
			choices.push(
				{ label: "编辑名称和颜色", icon: "edit", stays: true, run: () => editNotebook(notebooks, notebook) },
				{
					label: "删除本子",
					icon: "trash",
					danger: true,
					stays: true,
					run: () => askDeleteNotebook(notebooks, notebook, inside.length, back),
				},
			);
		showOverlay(<Sheet title={title} choices={choices} />);
	};

	return (
		<Screen
			title={title}
			back="鱼忘录"
			actions={<IconButton icon="more" label="更多" onClick={menu} />}
			footer={
				<>
					<span className="bar-count">{inside.length ? `${inside.length} 篇笔记` : ""}</span>
					<IconButton
						icon="write"
						label="写笔记"
						strong
						onClick={() =>
							push({
								screen: "note",
								noteId: newId(),
								notebookId: notebook?.id ?? startingNotebook(notebooks, defaultNotebook),
								fresh: true,
							})
						}
					/>
				</>
			}
		>
			{inside.length ? null : (
				<div className="empty">
					<img src="/fish.svg" alt="" />
					<p>还没有笔记</p>
					<small>趁还记得，点右下角写下来</small>
				</div>
			)}
			{groupNotes(inside, sort).map((group) => (
				<section key={group.label}>
					{group.label ? <h2>{group.label}</h2> : null}
					<div className="card">
						{group.notes.map((note) => {
							const home = notebooks.find((each) => each.id === note.notebookId);
							return (
								<SwipeRow
									key={note.id}
									onClick={() => push({ screen: "note", noteId: note.id, notebookId: note.notebookId })}
									actions={[
										{ icon: "move", label: "移动", run: () => askMoveNote(note, notebooks) },
										{ icon: "trash", label: "删除", danger: true, run: () => void deleteNote(note.id) },
									]}
								>
									<span className="note-row">
										<strong>{note.title}</strong>
										<span className="note-line">
											<time>{shortDate(sort === "created" ? note.createdAt : note.updatedAt)}</time>
											<span>{note.preview || "没有更多内容"}</span>
										</span>
										{notebookId || !home ? null : (
											<span className="note-home">
												<i className="dot" data-color={home.color} />
												{home.name}
											</span>
										)}
									</span>
								</SwipeRow>
							);
						})}
					</div>
				</section>
			))}
		</Screen>
	);
}

