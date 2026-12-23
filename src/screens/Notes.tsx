import { back, push, showOverlay } from "../app/router";
import { groupNotes, shortDate } from "../data/dates";
import { deleteNote, newId, useLibrary } from "../data/library";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { type Anchor, from, Menu, type MenuItem } from "../ui/Overlay";
import { IconButton, Screen, WriteButton } from "../ui/Screen";
import { Segments } from "../ui/Segments";
import { SwipeRow } from "../ui/SwipeRow";
import { startingNotebook } from "./Home";
import { askDeleteNotebook, askMoveNote, editNotebook } from "./overlays";

const SORTS: [Settings["sort"], string][] = [
	["updated", "修改时间"],
	["created", "创建时间"],
	["title", "标题"],
];

export function SortSegments() {
	const { sort } = useSettings();
	return <Segments label="排序方式" value={sort} options={SORTS} onChange={(next) => changeSettings({ sort: next })} />;
}

export function Notes({ notebookId }: { notebookId: string | null }) {
	const { notebooks, notes } = useLibrary();
	const { sort, defaultNotebook } = useSettings();
	const notebook = notebooks.find((each) => each.id === notebookId);
	const inside = notebookId ? notes.filter((note) => note.notebookId === notebookId) : notes;
	const title = notebook?.name ?? (notebookId ? "" : "全部笔记");

	const menu = (anchor: Anchor) => {
		const groups: MenuItem[][] = [];
		if (notebook)
			groups.push(
				[{ label: "编辑本子…", icon: "edit", opens: true, run: () => editNotebook(anchor, notebooks, notebook) }],
				[
					{
						label: "删除本子…",
						icon: "trash",
						danger: true,
						opens: true,
						disabled: notebooks.length < 2,
						run: () => askDeleteNotebook(notebook, inside.length, back),
					},
				],
			);
		showOverlay(<Menu anchor={anchor} label="更多" head={<SortSegments />} groups={groups} />);
	};
	const write = () =>
		push({
			screen: "note",
			noteId: newId(),
			notebookId: notebook?.id ?? startingNotebook(notebooks, defaultNotebook),
			fresh: true,
		});

	return (
		<>
			<Screen
				title={title}
				note={inside.length ? `${inside.length} 篇笔记` : undefined}
				canGoBack
				actions={<IconButton icon="more" label="更多" onClick={(button) => menu(from(button))} />}
			>
				{inside.length ? null : (
					<div className="empty">
						<img src="/fish.svg" alt="" />
						<p>点按右下角，写第一篇</p>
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
										label={note.title}
										onClick={() => push({ screen: "note", noteId: note.id, notebookId: note.notebookId })}
										actions={[
											{
												icon: "move",
												label: "移到其他本子…",
												short: "移动",
												opens: true,
												run: (anchor) => askMoveNote(anchor, note, notebooks),
											},
											{
												icon: "trash",
												label: "删除",
												short: "删除",
												danger: true,
												run: () => void deleteNote(note.id),
											},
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
													<i className="cover small" data-color={home.color} />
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
			<WriteButton onClick={write} />
		</>
	);
}
