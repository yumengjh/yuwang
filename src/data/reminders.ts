import { dayLabel } from "@yumg/yuetodo/tasks";
import { newId } from "./library";
import { createStore } from "./store";

/**
 * A reminder that somebody wrote: every day, on some days of the week, or once;
 * on its own, or about a note. Each device has its own ones, as it is the
 * device that rings. The times of to-dos are in the notes, see `reminding.ts`.
 */
export interface Reminder {
	id: string;
	/** What the notification says. Only one about a note may be without. */
	text: string;
	/** The smaller line below it. */
	detail?: string;
	/** "09:30", by the clock wherever one is. */
	time: string;
	/** Once, on this day: "2026-12-30". */
	day?: string;
	/** Every week on these, 0 for Sunday. Without this and a day: every day. */
	weekdays?: number[];
	noteId?: string;
	/** Kept, but silent for now. */
	off?: boolean;
	createdAt: number;
}

const KEY = "yuwanglu:reminders";
function read(): Reminder[] {
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(kept) ? kept : [];
	} catch {
		return [];
	}
}

export const reminders = createStore(read());
export const useReminders = reminders.use;
window.addEventListener("storage", (e) => {
	if (e.key === KEY) reminders.set(read());
});

function write(next: Reminder[]) {
	// Not said to be there unless it is.
	localStorage.setItem(KEY, JSON.stringify(next));
	reminders.set(next);
}

/** Add one, or put it in the place of the one with its id. */
export function saveReminder(part: Omit<Reminder, "id" | "createdAt">, old?: Reminder) {
	const next = { ...part, id: old?.id ?? newId(), createdAt: old?.createdAt ?? Date.now() };
	const all = reminders.get();
	write(all.some((each) => each.id === next.id) ? all.map((each) => (each.id === next.id ? next : each)) : [...all, next]);
}
export const deleteReminder = (id: string) => write(reminders.get().filter((each) => each.id !== id));

/** Monday first. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"];
const DAYS = { yesterday: "昨天", today: "今天", tomorrow: "明天" };
export const dayName = (day: string) => dayLabel(day, { locale: "zh-CN", names: DAYS });

/** "每天", "工作日", "每周一、三", "明天" */
export function whenWords({ day, weekdays }: Pick<Reminder, "day" | "weekdays">) {
	if (day) return dayName(day);
	if (!weekdays || weekdays.length === 7) return "每天";
	const chosen = WEEK.filter((each) => weekdays.includes(each));
	const key = chosen.join("");
	if (key === "12345") return "工作日";
	if (key === "60") return "周末";
	return `每周${chosen.map((each) => DAY_NAMES[each]).join("、")}`;
}
