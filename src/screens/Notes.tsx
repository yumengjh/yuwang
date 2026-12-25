import { type Anchor, from, IconButton, Menu, type MenuItem, Screen, Segments, TextButton } from "@yumg/float-glass/react";
import { useColumns } from "../app/columnCount";
import { push, showOverlay, useBeside, usePage } from "../app/router";
import { groupNotes, shortDate } from "../data/dates";
import { deleteNotes, findNotebook, newId, updateNotebook, useLibrary } from "../data/library";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { ChoosingBar, useChoosing } from "./choosing";
import { startingNotebook } from "./Home";
import { askImport } from "./importing";
import { NoteList } from "./NoteList";
import { askDeleteNotebook, askMoveNotes, editNotebook, noteActions, pinAction } from "./overlays";
import { Searchable } from "./Searchable";
import { useSyncing } from "./syncing";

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
	const { leave, onBack } = usePage();
	const beside = useBeside();
	const columns = useColumns();
	const { sort, groupByDate, view, defaultNotebook } = settings;
	const notebook = findNotebook(notebookId);
	const inside = notebookId ? notes.filter((note) => note.notebookId === notebook?.id) : notes;
	const title = notebook?.name ?? (notebookId ? "" : "全部笔记");
	const choosing = useChoosing(inside);
	const { chosen, ids } = choosing;
	const { byHand, words, askAndTell } = useSyncing();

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
		groups.push([
			{
				label: "导入…",
				icon: "import",
				opens: true,
				run: () => askImport(notebook?.id ?? startingNotebook(notebooks, defaultNotebook)),
			},
		]);
		if (byHand) groups.push([{ label: "立即同步", icon: "sync", run: () => void askAndTell() }]);
		if (notebook)
			groups.push(
				[
					{
						label: "不列入待办",
						icon: "select",
						checked: Boolean(notebook.noTodos),
						run: () => updateNotebook(notebook.id, { noTodos: notebook.noTodos ? undefined : true }),
					},
					{ label: "编辑本子…", icon: "edit", opens: true, run: () => editNotebook(anchor, notebooks, notebook) },
				],
				[
					{
						label: "删除本子…",
						icon: "trash",
						danger: true,
						opens: true,
						disabled: notebooks.length < 2,
						run: () => askDeleteNotebook(notebook, inside.length, leave),
					},
				],
			);
		showOverlay(
			<Menu
				anchor={anchor}
				label="更多"
				head={<SortSegments />}
				groups={groups}
				foot={byHand ? <span>{words}</span> : undefined}
			/>,
		);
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
				onBack={onBack}
				left={chosen ? choosing.left : undefined}
				actions={
					chosen ? choosing.done : <IconButton icon="more" label="更多" onClick={(button) => menu(from(button))} />
				}
			>
				{inside.length ? null : columns > 1 ? (
					// The fish is beside it already, where no note is open.
					<div className="empty">
						<p>这里还没有笔记</p>
					</div>
				) : (
					<div className="empty">
						<img src="/fish.svg" alt="" />
						<p>点按右下角，写第一篇</p>
					</div>
				)}
				<NoteList
					groups={groupNotes(inside, settings)}
					view={view}
					notebooks={notebookId ? undefined : notebooks}
					current={beside.note}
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
