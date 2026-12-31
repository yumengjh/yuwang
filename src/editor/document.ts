import { pageInkReader } from "@yumg/yueboard/reader";
import { type Block, listOrdinals, plainTextOf } from "@yumg/yueditor/react";
import { collectTimetables, endOf, lessonsOf, startOf, toTimetable } from "@yumg/yuetimetable/lessons";
import { collectTasks, dueOf, fromDay, isImportant, timeOf } from "@yumg/yuetodo/tasks";
import { plainDate } from "../data/dates";
import type { Summary } from "../data/library";
import { NOTE_PARTS, type NoteDocument, type NotePart } from "../data/types";
import type { Picture } from "./thumb";

/** The only files that know what a document is made of are in this folder. */

export const emptyDocument = (): NoteDocument => [
	{ id: crypto.getRandomValues(new Uint32Array(2)).join("-"), type: "heading", props: { level: 1 }, content: [] },
];

const NAMES: Record<string, string> = { image: "图片", table: "表格", attachment: "附件", code: "代码", board: "画板", sticker: "贴纸", timetable: "课程表", ink: "手绘" };
const isPart = (type: string): type is NotePart => (NOTE_PARTS as readonly string[]).includes(type);

function pictureOf(block: Block): Picture | undefined {
	const { src, data } = block.props as { src?: string; data?: object };
	if (block.type === "image" && src) return { src };
	if (block.type === "board" && data) return { board: data };
}
/** Lies on the note, and takes no place in its text. */
const lies = (block: Block) => block.type === "sticker" && (block.props as { place?: string }).place === "free";
/** What is written on the notes and shapes that were drawn over the text; strokes say nothing. */
const inkText = (block: Block) => pageInkReader.blocks[0].schema.plainText(block as never);

/** The first line is the title, the next ones the preview; null when there is nothing. */
export function summarize(document: NoteDocument): Summary | null {
	const shown: string[] = [];
	const lines: string[] = [];
	const has = new Set<NotePart>();
	let picture: Picture | undefined;
	let sticker: Picture | undefined;
	let drawn = false;
	for (const block of document as Block[]) {
		// Decoration: it is only told where there is nothing else.
		if (block.type === "sticker") {
			const { src } = block.props as { src?: string };
			if (src) sticker ??= { src };
			continue;
		}
		// Neither is it a line of the note, but what is written there can be found.
		if (block.type === "ink") {
			const text = inkText(block).trim();
			if (text) lines.push(text);
			drawn = true;
			continue;
		}
		// The editor knows a timetable only once it was open; notes may come in before.
		const text = (block.type === "timetable" ? lessonLines(block) : plainTextOf(block)).trim();
		if (text) lines.push(text);
		if (shown.length < 4) {
			// The courses are no line of the note; they are only searched for.
			const line = block.type === "timetable" ? "" : block.type === "code" ? text.split("\n")[0] : text.replace(/\s*\n\s*/g, " ");
			const name = NAMES[block.type];
			if (line || name) shown.push(line || `[${name}]`);
		}
		if (isPart(block.type)) has.add(block.type);
		picture ??= pictureOf(block);
	}
	if (!shown.length && (sticker || drawn)) shown.push(`[${sticker ? NAMES.sticker : NAMES.ink}]`);
	if (!shown.length) return null;
	const [title, ...rest] = shown;
	return {
		title: title.slice(0, 120),
		preview: rest.join(" ").slice(0, 160),
		text: lines.join("\n"),
		has: [...has],
		tasks: has.has("todo") ? collectTasks(document as Block[]) : undefined,
		tables: has.has("timetable") ? collectTimetables(document as Block[]) : undefined,
		picture: picture ?? sticker,
	};
}

/** Behind the text of a to-do: "（12月30日，重要）". */
function factsOf(block: Block) {
	const due = fromDay(dueOf(block));
	const facts = [due && [plainDate(+due), timeOf(block)].filter(Boolean).join(" "), isImportant(block) && "重要"].filter(Boolean);
	return facts.length ? `（${facts.join("，")}）` : "";
}

const WEEKDAYS = "一二三四五六日";
/** A line for each lesson: "周一 08:00–09:40 高等数学，A201，张老师，1-16 周". */
function lessonLines(block: Block) {
	const table = toTimetable(block.props);
	const weekly = ({ weeks, odd }: { weeks?: string; odd?: string }) =>
		weeks || odd ? `${weeks ? `${weeks} ` : ""}${odd ? (odd === "odd" ? "单" : "双") : ""}周` : "";
	const line = (when: string, ...parts: (string | undefined)[]) => [when, parts.filter(Boolean).join("，")].filter(Boolean).join(" ");
	return [
		...lessonsOf(table).map(({ course, slot }) =>
			line(
				`周${WEEKDAYS[slot.day - 1]} ${startOf(table, slot)}–${endOf(table, slot)}`,
				course.name,
				slot.place,
				course.teacher,
				weekly(slot),
			),
		),
		...table.courses.filter((course) => !course.times.length).map((course) => line("", course.name, weekly(course))),
	].join("\n");
}

/** For other apps: the text as it looks, without any marks of Markdown. */
export function toPlainText(document: NoteDocument) {
	const blocks = (document as Block[]).filter((block) => !lies(block) && (block.type !== "ink" || inkText(block).trim()));
	// What was drawn between two items does not begin the list anew.
	const inText = blocks.filter((block) => block.type !== "ink");
	const ordinals = new Map(listOrdinals(inText).map((ordinal, i) => [inText[i], ordinal]));
	return blocks
		.map((block) => {
			const text = block.type === "timetable" ? lessonLines(block) : block.type === "ink" ? inkText(block) : plainTextOf(block);
			const { indent = 0, checked } = block.props as { indent?: number; checked?: boolean };
			const mark = { bulleted: "• ", numbered: `${ordinals.get(block)}. `, todo: checked ? "☑ " : "☐ " }[block.type];
			const facts = block.type === "todo" ? factsOf(block) : "";
			return mark ? "  ".repeat(indent) + mark + text + facts : text || (NAMES[block.type] ? `[${NAMES[block.type]}]` : "");
		})
		.join("\n")
		.trim();
}
