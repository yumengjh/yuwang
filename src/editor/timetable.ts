import { propsOf, shortPlace, type Timetable, timetablePlugin } from "@yumg/yuetimetable";
import { currentOf, dayOf, lessonsOn, toTimetable, weekOf } from "@yumg/yuetimetable/lessons";
import "@yumg/yuetimetable/style.css";
import { coverScreen } from "../app/router";
import type { Note, NoteTable } from "../data/types";
import { write } from "./write";

/** Android's back button reaches the app, not the cards of a timetable. */
let uncover: (() => unknown) | null = null;
export const covering = {
	onOpen(close: () => void) {
		uncover?.();
		uncover = coverScreen(close);
	},
	onClose() {
		uncover?.();
		uncover = null;
	},
};

/** The timetable among the blocks of a note; it finds the assistant there itself. */
export const timetable = timetablePlugin(covering);

/** From a timetable's own page into the note it is in. */
export function changeTable(noteId: string, block: string, table: Timetable) {
	const props = propsOf(table);
	return write(noteId, {
		document: (blocks) =>
			blocks.some((each) => each.id === block)
				? blocks.map((each) =>
						each.id === block
							? { ...each, props: Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined)) }
							: each,
					)
				: null,
		editor: (editor) => editor.updateBlocks([block], { props }),
	});
}

export interface Lessons {
	noteId: string;
	block: string;
	/** "10:00 英语", "今天没有课了" */
	text: string;
	/** "B104，" and "40 分钟后", or "还有 20 分钟" */
	about: string[];
}

const long = (minutes: number) => {
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return [hours && `${hours} 小时`, (rest || !hours) && `${rest} 分钟`].filter(Boolean).join(" ");
};

/**
 * Where to be: what is on, or comes next today, of the timetables that this day
 * is in. Null without any, as in the holidays.
 */
export function lessonsNow(notes: Note[], now: Date): Lessons | null {
	const today = dayOf(now);
	const found = notes
		// The same lessons once more.
		.filter((note) => !note.conflictOf)
		.flatMap((note) => (note.tables ?? []).map((each: NoteTable) => ({ ...each, noteId: note.id })))
		.map((each) => ({ ...each, table: toTimetable(each.table) }))
		.filter(({ table }) => table.courses.length && (!table.start || weekOf(table, today)))
		.map(({ noteId, block, table }) => ({ noteId, block, table, ...currentOf(table, now) }));
	if (!found.length) return null;
	const soonest = <T extends { minutes: number }>(pick: (each: (typeof found)[number]) => T | null) =>
		found.filter(pick).sort((a, b) => (pick(a)?.minutes ?? 0) - (pick(b)?.minutes ?? 0))[0];
	const about = (place: string | undefined, when: string) => (place ? [`${shortPlace(place)}，`, when] : [when]);
	const running = soonest((each) => each.on);
	if (running?.on) {
		const { lesson, minutes } = running.on;
		return { ...idsOf(running), text: lesson.course.name, about: about(lesson.slot.place, `还有 ${long(minutes)}`) };
	}
	const coming = soonest((each) => each.next);
	if (coming?.next) {
		const { lesson, minutes } = coming.next;
		return {
			...idsOf(coming),
			text: `${coming.table.periods[lesson.slot.from - 1].from} ${lesson.course.name}`,
			about: about(lesson.slot.place, `${long(minutes)}后`),
		};
	}
	const had = found.find(({ table }) => lessonsOn(table, today).length);
	return { ...idsOf(had ?? found[0]), text: had ? "今天没有课了" : "今天没有课", about: [] };
}
const idsOf = ({ noteId, block }: { noteId: string; block: string }) => ({ noteId, block });
