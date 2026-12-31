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

const NAMES: Record<string, string> = { image: "图片", table: "表格", attachment: "附件", code: "代码", board: "画板", sticker: "贴纸", timetable: "课程表", math: "公式", mermaid: "图表", ink: "手绘" };
const isPart = (type: string): type is NotePart => (NOTE_PARTS as readonly string[]).includes(type);

function pictureOf(block: Block): Picture | undefined {
	const { src, data } = block.props as { src?: string; data?: object };
	if (block.type === "image" && src) return { src };
	if (block.type === "board" && data) return { board: data };
}
/** The editor knows the blocks of its plugins only once it was open; notes may come in before. */
function textOf(block: Block): string {
	const { tex, code } = block.props as { tex?: unknown; code?: unknown };
	if (block.type === "timetable") return lessonLines(block);
	if (block.type === "math") return String(tex ?? "");
	if (block.type === "mermaid") return String(code ?? "");
	// What is written on the notes and shapes that were drawn over the text; strokes say nothing.
	if (block.type === "ink") return pageInkReader.blocks[0].schema.plainText(block as never);
	return plainTextOf(block);
}
/** What of it is a line of the note; of the others there is only the name. They are searched for, too. */
function lineOf({ type }: Block, text: string) {
	if (type === "timetable" || type === "mermaid") return "";
	return type === "code" ? text.split("\n")[0] : text.replace(/\s*\n\s*/g, " ");
}
/** What is behind the text: nothing that is written, and alone not a note. */
const behind = (block: Block) => block.type === "paper";
/** Lies on the note, and takes no place in its text. */
const lies = (block: Block) => block.type === "sticker" && (block.props as { place?: string }).place === "free";

/** The first line is the title, the next ones the preview; null when there is nothing. */
export function summarize(document: NoteDocument): Summary | null {
	const shown: string[] = [];
	const lines: string[] = [];
	const has = new Set<NotePart>();
	let picture: Picture | undefined;
	let sticker: Picture | undefined;
	let drawn = false;
	for (const block of document as Block[]) {
		if (behind(block)) continue;
		// Decoration: it is only told where there is nothing else.
		if (block.type === "sticker") {
			const { src } = block.props as { src?: string };
			if (src) sticker ??= { src };
			continue;
		}
		// Neither is it a line of the note, but what is written there can be found.
		if (block.type === "ink") {
			const text = textOf(block).trim();
			if (text) lines.push(text);
			drawn = true;
			continue;
		}
		const text = textOf(block).trim();
		if (text) lines.push(text);
		if (shown.length < 4) {
			const line = lineOf(block, text);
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
	const blocks = (document as Block[]).filter((block) => !behind(block) && !lies(block) && (block.type !== "ink" || textOf(block).trim()));
	// What was drawn between two items does not begin the list anew.
	const inText = blocks.filter((block) => block.type !== "ink");
	const ordinals = new Map(listOrdinals(inText).map((ordinal, i) => [inText[i], ordinal]));
	return blocks
		.map((block) => {
			// Its source says nothing to someone who only reads.
			const text = block.type === "mermaid" ? "" : textOf(block);
			const { indent = 0, checked } = block.props as { indent?: number; checked?: boolean };
			const mark = { bulleted: "• ", numbered: `${ordinals.get(block)}. `, todo: checked ? "☑ " : "☐ " }[block.type];
			const facts = block.type === "todo" ? factsOf(block) : "";
			return mark ? "  ".repeat(indent) + mark + text + facts : text || (NAMES[block.type] ? `[${NAMES[block.type]}]` : "");
		})
		.join("\n")
		.trim();
}
