import { toast } from "@yumg/float-glass/react";
import { noticesChanged, type Source, startNotices } from "../app/notices";
import { start } from "../app/router";
import { findAny, getLibrary, onLibrary } from "../data/library";
import { reminders } from "../data/reminders";
import { settings } from "../data/settings";
import { openNotes } from "../editor/sync";
import { changeTask } from "../editor/todo";

const LATER = { id: "later", label: "一小时后再提醒", again: 60 };
const DONE = { id: "done", label: "完成", unlocked: true };

function openNote(noteId: string, at?: string) {
	const note = findAny(noteId);
	if (!note || note.deletedAt) return toast("这篇笔记已经删除");
	start({ screen: "note", noteId, notebookId: note.notebookId, at });
	// Open already: it does not go there by itself.
	if (at) openNotes.get(noteId)?.editor()?.scrollToBlock(at);
}

/** To-dos that have a time. What they say stays in the app unless it is wanted otherwise. */
const todos: Source = {
	kind: "todo",
	list() {
		const { noticeText } = settings.get();
		return getLibrary().notes.flatMap((note) =>
			(note.tasks ?? []).flatMap(({ id, text, checked, due, time }) =>
				checked || !due || !time
					? []
					: [
							{
								ref: [note.id, id],
								at: `${due}T${time}`,
								title: noticeText ? text : "有一件待办到时间了",
								body: noticeText ? note.title : "",
								buttons: [DONE, LATER],
							},
						],
			),
		);
	},
	async answer([noteId, taskId], action) {
		if (action === "done") await changeTask(noteId, taskId, { checked: true });
		else openNote(noteId, taskId);
	},
};

/** Those that somebody wrote. Their words are for the notification: they are shown as they are. */
const own: Source = {
	kind: "own",
	list() {
		const { noticeText } = settings.get();
		return reminders.get().flatMap(({ id, text, detail, time, day, weekdays, noteId, off }) => {
			const note = noteId ? findAny(noteId) : undefined;
			if (off || (noteId && (!note || note.deletedAt))) return [];
			const title = noticeText ? note?.title : undefined;
			return [
				{
					ref: [id],
					...(day ? { at: `${day}T${time}` } : { every: { time, weekdays } }),
					title: text || title || "有一篇笔记到时间看了",
					body: detail || (text && title) || "",
					buttons: [LATER],
				},
			];
		});
	},
	answer([id]) {
		const reminder = reminders.get().find((each) => each.id === id);
		if (reminder?.noteId) openNote(reminder.noteId);
		else start({ screen: "reminders" });
	},
};

/** Once the notes are there. */
export function startReminding() {
	onLibrary(noticesChanged);
	settings.subscribe(noticesChanged);
	reminders.subscribe(noticesChanged);
	startNotices([todos, own]);
}
