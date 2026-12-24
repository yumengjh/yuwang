import { type Block, htmlToBlocks, parseMarkdown } from "@yumg/yueditor/react";
import { newId, saveNote } from "../data/library";
import type { NoteDocument } from "../data/types";
import { emptyDocument, summarize } from "./document";

/** By their ending: phones often know no type for Markdown. */
export const IMPORTED = ".md,.markdown,.txt,.html,.htm,text/*";
/** Read at once; more than this is no text somebody wrote. */
const MOST = 50 * 1024 * 1024;

/** Text from an older Chinese Windows is not UTF-8. */
async function textOf(file: File) {
	const bytes = await file.arrayBuffer();
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder("gb18030").decode(bytes);
	}
}

/** What other apps write above the text; only the title means something here. */
function withoutFrontMatter(text: string) {
	const [all, facts] = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/) ?? [];
	// A line between two paragraphs looks the same: there have to be facts in it.
	if (!all || !/^[\w-]+:/m.test(facts)) return { text };
	const title = facts.match(/^title:[ \t]*(["']?)(.+?)\1[ \t]*$/m)?.[2];
	return { text: text.slice(all.length), title };
}

const paragraphs = (text: string): Block[] =>
	text.split(/\r?\n/).flatMap((line) =>
		line.trim() ? [{ id: newId(), type: "paragraph", props: {}, content: [{ text: line.trimEnd() }] }] : [],
	);

async function read(file: File): Promise<NoteDocument> {
	if (file.size > MOST) throw new Error("too large");
	const text = await textOf(file);
	const name = file.name.replace(/\.[^.]*$/, "");
	let title: string | undefined;
	let blocks: Block[];
	if (/\.html?$/i.test(file.name)) blocks = htmlToBlocks(text);
	else if (/\.(md|markdown)$/i.test(file.name)) {
		const rest = withoutFrontMatter(text);
		title = rest.title;
		blocks = parseMarkdown(rest.text);
	} else blocks = paragraphs(text);
	// A note begins with its title.
	if (blocks[0]?.type === "heading" && blocks[0].props.level === 1) return blocks as NoteDocument;
	const [heading] = emptyDocument() as Block[];
	return [{ ...heading, content: [{ text: title ?? name }] }, ...blocks] as NoteDocument;
}

/** Each file becomes a note of its own; tells which ones are there now, and how many could not be read. */
export async function importNotes(files: File[], notebookId: string) {
	const ids: string[] = [];
	let failed = 0;
	for (const file of files) {
		try {
			const document = await read(file);
			const id = newId();
			if (await saveNote(id, notebookId, document, summarize(document), true)) ids.push(id);
			else failed++;
		} catch (error) {
			console.error(error);
			failed++;
		}
	}
	return { ids, failed };
}
