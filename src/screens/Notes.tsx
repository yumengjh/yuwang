import { back, push, showOverlay } from "../app/router";
import { groupNotes, shortDate } from "../data/dates";
import { deleteNotes, newId, useLibrary } from "../data/library";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { type Anchor, from, Menu, type MenuItem } from "../ui/Overlay";
import { IconButton, Screen, TextButton } from "../ui/Screen";
import { Segments } from "../ui/Segments";
import { ChoosingBar, useChoosing } from "./choosing";
import { startingNotebook } from "./Home";
import { NoteList } from "./NoteList";
import { askDeleteNotebook, askMoveNotes, editNotebook, noteActions, pinAction } from "./overlays";
import { Searchable } from "./Searchable";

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
	const settings = useSettings();
	const { sort, groupByDate, view, defaultNotebook } = settings;
	const notebook = notebooks.find((each) => each.id === notebookId);
	const inside = notebookId ? notes.filter((note) => note.notebookId === notebookId) : notes;
	const title = notebook?.name ?? (notebookId ? "" : "全部笔记");
	const choosing = useChoosing(inside);
	const { chosen, ids } = choosing;

	const menu = (anchor: Anchor) => {
		const gallery = view === "gallery";
		const groups: MenuItem[][] = [
			[
				{
					label: gallery ? "用列表显示" : "用画廊显示",
					icon: gallery ? "list" : "grid",
					run: () => changeSettings({ view: gallery ? "list" : "gallery" }),
				},
				{
					label: "按日期分组",
					icon: "calendar",
					checked: groupByDate,
					disabled: gallery || sort === "title",
					run: () => changeSettings({ groupByDate: !groupByDate }),
				},
				{ label: "选择笔记", icon: "select", disabled: !inside.length, run: choosing.start },
			],
		];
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
		<Searchable
			notebook={notebook}
			onWrite={write}
			bar={
				chosen ? (
					<ChoosingBar>
						<TextButton
							icon="move"
							label="移动"
							disabled={!ids.length}
							onClick={(button) => askMoveNotes(from(button), ids, notebook?.id, notebooks, choosing.leave)}
						/>
						<TextButton
							icon="trash"
							label="删除"
							danger
							disabled={!ids.length}
							onClick={() => {
								void deleteNotes(ids);
								choosing.leave();
							}}
						/>
					</ChoosingBar>
				) : undefined
			}
		>
			<Screen
				title={chosen ? choosing.title : title}
				note={inside.length ? `${inside.length} 篇笔记` : undefined}
				canGoBack
				left={chosen ? choosing.left : undefined}
				actions={
					chosen ? choosing.done : <IconButton icon="more" label="更多" onClick={(button) => menu(from(button))} />
				}
			>
				{inside.length ? null : (
					<div className="empty">
						<img src="/fish.svg" alt="" />
						<p>点按右下角，写第一篇</p>
					</div>
				)}
				<NoteList
					groups={groupNotes(inside, settings)}
					view={view}
					notebooks={notebookId ? undefined : notebooks}
					chosen={chosen}
					when={(note) => shortDate(sort === "created" ? note.createdAt : note.updatedAt)}
					onOpen={(note) =>
						chosen
							? choosing.toggle(note.id)
							: push({ screen: "note", noteId: note.id, notebookId: note.notebookId })
					}
					actions={(note) => noteActions(note, notebooks)}
					lead={pinAction}
				/>
			</Screen>
		</Searchable>
	);
}
