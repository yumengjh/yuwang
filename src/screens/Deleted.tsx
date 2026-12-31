import { type Anchor, from, IconButton, Menu, Screen, TextButton, toast } from "@yumg/float-glass/react";
import { push, showOverlay, useBeside, usePage } from "../app/router";
import { DELETED_DAYS, daysLeft } from "../data/dates";
import { restoreNotes, useLibrary } from "../data/library";
import { ChoosingBar, useChoosing } from "./choosing";
import { NoteList } from "./NoteList";
import { askErase } from "./overlays";

export function restore(ids: string[]) {
	restoreNotes(ids);
	toast(ids.length > 1 ? `已恢复 ${ids.length} 篇笔记` : "已恢复笔记");
}

/** Deleted notes, kept for a while. */
export function Deleted() {
	const { deleted } = useLibrary();
	const { onBack } = usePage();
	const beside = useBeside();
	const choosing = useChoosing(deleted);
	const { chosen, ids } = choosing;
	const menu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="更多"
				groups={[
					[{ label: "选择笔记", icon: "select", run: choosing.start }],
					[
						{
							label: "全部永久删除…",
							icon: "trash",
							danger: true,
							opens: true,
							run: () => askErase(deleted.map((note) => note.id)),
						},
					],
				]}
			/>,
		);
	return (
		<>
			<Screen
				title={chosen ? choosing.title : "最近删除"}
				note={`笔记在这里保留 ${DELETED_DAYS} 天，之后永久删除`}
				onBack={onBack}
				left={chosen ? choosing.left : undefined}
				actions={
					chosen ? (
						choosing.done
					) : (
						<IconButton menu icon="more" label="更多" disabled={!deleted.length} onClick={(button) => menu(from(button))} />
					)
				}
			>
				{deleted.length ? (
					<NoteList
						groups={[{ label: "", notes: deleted }]}
						current={beside.note}
						chosen={chosen}
						when={(note) => `还剩 ${Math.max(1, daysLeft(note.deletedAt ?? 0))} 天`}
						onOpen={(note) =>
							chosen
								? choosing.toggle(note.id)
								: push({ screen: "note", noteId: note.id, notebookId: note.notebookId })
						}
						actions={(note) => [
							{ icon: "restore", label: "恢复", short: "恢复", run: () => restore([note.id]) },
							{
								icon: "trash",
								label: "永久删除…",
								short: "删除",
								danger: true,
								opens: true,
								run: () => askErase([note.id]),
							},
						]}
					/>
				) : (
					<div className="empty">
						<p>没有删除的笔记</p>
					</div>
				)}
			</Screen>
			{chosen ? (
				<ChoosingBar>
					<TextButton
						icon="restore"
						label="恢复"
						disabled={!ids.length}
						onClick={() => {
							restore(ids);
							choosing.leave();
						}}
					/>
					<TextButton
						icon="trash"
						label="永久删除"
						danger
						disabled={!ids.length}
						onClick={() => askErase(ids, choosing.leave)}
					/>
				</ChoosingBar>
			) : null}
		</>
	);
}
