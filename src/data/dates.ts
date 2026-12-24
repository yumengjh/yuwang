import type { Settings } from "./settings";
import type { Note } from "./types";

const DAY = 86_400_000;
const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
/** Whole days before today, whatever the hour (and daylight saving). */
const daysAgo = (time: number) => Math.round((midnight(Date.now()) - midnight(time)) / DAY);
const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("zh-CN", options);
const clock = format({ hour: "2-digit", minute: "2-digit", hour12: false });
const weekday = format({ weekday: "long" });
const day = format({ year: "numeric", month: "numeric", day: "numeric" });
const monthDay = format({ month: "long", day: "numeric" });

/** "11月3日", "2025/11/3" */
export const plainDate = (time: number) =>
	(new Date(time).getFullYear() === new Date().getFullYear() ? monthDay : day).format(time);

/** "14:05", "昨天", "星期二", "11月3日", "2025/11/3" */
export function shortDate(time: number) {
	const ago = daysAgo(time);
	if (ago <= 0) return clock.format(time);
	if (ago === 1) return "昨天";
	if (ago < 7) return weekday.format(time);
	return plainDate(time);
}

/** "今天 14:05", "11月3日 14:05" */
export function longDate(time: number) {
	const ago = daysAgo(time);
	const date = ago === 0 ? "今天" : ago === 1 ? "昨天" : ago < 300 ? monthDay.format(time) : day.format(time);
	return `${date} ${clock.format(time)}`;
}

function period(time: number) {
	const ago = daysAgo(time);
	if (ago <= 0) return "今天";
	if (ago === 1) return "昨天";
	if (ago < 7) return "过去 7 天";
	if (ago < 30) return "过去 30 天";
	const date = new Date(time);
	return date.getFullYear() === new Date().getFullYear() ? `${date.getMonth() + 1}月` : `${date.getFullYear()}年`;
}

/** How long deleted notes are kept. */
export const DELETED_DAYS = 30;
export const daysLeft = (deletedAt: number) => DELETED_DAYS - daysAgo(deletedAt);

export interface NoteGroup {
	label: string;
	pinned?: boolean;
	notes: Note[];
}

/** Notes in the chosen order: the pinned ones first, the others under headings by time. */
export function groupNotes(all: Note[], { sort, groupByDate, view }: Pick<Settings, "sort" | "groupByDate" | "view">) {
	const time = (note: Note) => (sort === "created" ? note.createdAt : note.updatedAt);
	const order =
		sort === "title"
			? (a: Note, b: Note) => a.title.localeCompare(b.title, "zh-CN")
			: (a: Note, b: Note) => time(b) - time(a);
	const groups: NoteGroup[] = [];
	const pinned = all.filter((note) => note.pinned).sort(order);
	if (pinned.length) groups.push({ label: "置顶", pinned: true, notes: pinned });
	// In the gallery a heading for every day would leave most rows half empty.
	const byDate = groupByDate && sort !== "title" && view === "list";
	for (const note of all.filter((each) => !each.pinned).sort(order)) {
		// Something has to say where the pinned ones end.
		const label = byDate ? period(time(note)) : pinned.length ? "笔记" : "";
		const last = groups.at(-1);
		if (last && !last.pinned && last.label === label) last.notes.push(note);
		else groups.push({ label, notes: [note] });
	}
	return groups;
}
