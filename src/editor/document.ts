import { type Block, listOrdinals, plainTextOf } from "@yumg/yueditor/react";
import { collectTasks, dueOf, fromDay, isImportant, timeOf } from "@yumg/yuetodo/tasks";
import { plainDate } from "../data/dates";
import type { Summary } from "../data/library";
import { NOTE_PARTS, type NoteDocument, type NotePart } from "../data/types";
import type { Picture } from "./thumb";

/** The only files that know what a document is made of are in this folder. */

export const emptyDocument = (): NoteDocument => [
	{ id: crypto.getRandomValues(new Uint32Array(2)).join("-"), type: "heading", props: { level: 1 }, content: [] },
];

const NAMES: Record<string, string> = { image: "图片", table: "表格", attachment: "附件", code: "代码", board: "画板", sticker: "贴纸" };
const isPart = (type: string): type is NotePart => (NOTE_PARTS as readonly string[]).includes(type);

function pictureOf(block: Block): Picture | undefined {
	const { src, data } = block.props as { src?: string; data?: object };
	if (block.type === "image" && src) return { src };
	if (block.type === "board" && data) return { board: data };
}
/** Lies on the note, and takes no place in its text. */
const lies = (block: Block) => block.type === "sticker" && (block.props as { place?: string }).place === "free";

/** The first line is the title, the next ones the preview; null when there is nothing. */
export function summarize(document: NoteDocument): Summary | null {
	const shown: string[] = [];
	const lines: string[] = [];
	const has = new Set<NotePart>();
	let picture: Picture | undefined;
	let sticker: Picture | undefined;
	for (const block of document as Block[]) {
		// Decoration: it is only told where there is nothing else.
		if (block.type === "sticker") {
			const { src } = block.props as { src?: string };
			if (src) sticker ??= { src };
			continue;
		}
		const text = plainTextOf(block).trim();
		if (text) lines.push(text);
		if (shown.length < 4) {
			const line = block.type === "code" ? text.split("\n")[0] : text.replace(/\s*\n\s*/g, " ");
			const name = NAMES[block.type];
			if (line || name) shown.push(line || `[${name}]`);
		}
		if (isPart(block.type)) has.add(block.type);
		picture ??= pictureOf(block);
	}
	if (!shown.length && sticker) shown.push(`[${NAMES.sticker}]`);
	if (!shown.length) return null;
	const [title, ...rest] = shown;
	return {
		title: title.slice(0, 120),
		preview: rest.join(" ").slice(0, 160),
		text: lines.join("\n"),
		has: [...has],
		tasks: has.has("todo") ? collectTasks(document as Block[]) : undefined,
		picture: picture ?? sticker,
	};
}

/** Behind the text of a to-do: "（12月30日，重要）". */
function factsOf(block: Block) {
	const due = fromDay(dueOf(block));
	const facts = [due && [plainDate(+due), timeOf(block)].filter(Boolean).join(" "), isImportant(block) && "重要"].filter(Boolean);
	return facts.length ? `（${facts.join("，")}）` : "";
}

/** For other apps: the text as it looks, without any marks of Markdown. */
export function toPlainText(document: NoteDocument) {
	const blocks = (document as Block[]).filter((block) => !lies(block));
	const ordinals = listOrdinals(blocks);
	return blocks
		.map((block, i) => {
			const text = plainTextOf(block);
			const { indent = 0, checked } = block.props as { indent?: number; checked?: boolean };
			const mark = { bulleted: "• ", numbered: `${ordinals[i]}. `, todo: checked ? "☑ " : "☐ " }[block.type];
			const facts = block.type === "todo" ? factsOf(block) : "";
			return mark ? "  ".repeat(indent) + mark + text + facts : text || (NAMES[block.type] ? `[${NAMES[block.type]}]` : "");
		})
		.join("\n")
		.trim();
}
