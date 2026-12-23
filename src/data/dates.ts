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

/** "14:05", "昨天", "星期二", "2026/11/3" */
export function shortDate(time: number) {
	const ago = daysAgo(time);
	if (ago <= 0) return clock.format(time);
	if (ago === 1) return "昨天";
	return ago < 7 ? weekday.format(time) : day.format(time);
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

/** Notes in the chosen order, under headings by time (none when by title). */
export function groupNotes(notes: Note[], sort: Settings["sort"]) {
	if (sort === "title") {
		const sorted = [...notes].sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));
		return sorted.length ? [{ label: "", notes: sorted }] : [];
	}
	const time = (note: Note) => (sort === "created" ? note.createdAt : note.updatedAt);
	const groups: { label: string; notes: Note[] }[] = [];
	for (const note of [...notes].sort((a, b) => time(b) - time(a))) {
		const label = period(time(note));
		const last = groups.at(-1);
		if (last?.label === label) last.notes.push(note);
		else groups.push({ label, notes: [note] });
	}
	return groups;
}
