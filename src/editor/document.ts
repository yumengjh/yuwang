import type { Block } from "@yumg/yueditor/react";
import type { NoteDocument } from "../data/types";

/** The only file, with NoteEditor, that knows what a document is made of. */

export const emptyDocument = (): NoteDocument => [
	{ id: crypto.getRandomValues(new Uint32Array(2)).join("-"), type: "heading", props: { level: 1 }, content: [] },
];

const NAMES: Record<string, string> = { image: "图片", table: "表格", divider: "", attachment: "附件", code: "代码" };

function lineOf(block: Block) {
	const text = (block.content ?? []).map((run) => run.text).join("");
	if (text.trim()) return text.trim();
	const { code, name } = block.props as { code?: string; name?: string };
	const line = (code ?? name ?? "").trim().split("\n")[0];
	return line || (NAMES[block.type] ? `[${NAMES[block.type]}]` : "");
}

/** The first line is the title, the next ones the preview; null when there is nothing. */
export function summarize(document: NoteDocument) {
	const lines: string[] = [];
	for (const block of document as Block[]) {
		const line = lineOf(block);
		if (line) lines.push(line);
		if (lines.length > 3) break;
	}
	if (!lines.length) return null;
	const [title, ...rest] = lines;
	return { title: title.slice(0, 120), preview: rest.join(" ").slice(0, 160) };
}
