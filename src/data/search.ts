import type { Note, NotePart } from "./types";

export interface Found {
	note: Note;
	/** The line around the first match in the text, when there is one. */
	line: string;
}

const AROUND = 14;

export const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Notes with every word somewhere in them: matches in the title first, then the latest. */
export function findNotes(notes: Note[], query: string, part: NotePart | null): Found[] {
	const words = wordsOf(query);
	const found: (Found & { titled: boolean })[] = [];
	for (const note of notes) {
		if (part && !note.has?.includes(part)) continue;
		const title = note.title.toLowerCase();
		const text = note.text ?? note.preview;
		const lower = text.toLowerCase();
		if (!words.every((word) => title.includes(word) || lower.includes(word))) continue;
		// The title is the first line of the text, and shown already.
		const start = text.startsWith(note.title) ? note.title.length : 0;
		const at = Math.min(...words.map((word) => lower.indexOf(word, start)).filter((i) => i >= 0));
		found.push({
			note,
			line: Number.isFinite(at) ? lineAt(text, at) : note.preview,
			titled: words.length > 0 && words.every((word) => title.includes(word)),
		});
	}
	return found.sort((a, b) => Number(b.titled) - Number(a.titled) || b.note.updatedAt - a.note.updatedAt);
}

function lineAt(text: string, at: number) {
	const start = text.lastIndexOf("\n", at - 1) + 1;
	const from = at - start > AROUND ? at - AROUND : start;
	const end = text.indexOf("\n", at);
	return (from > start ? "…" : "") + text.slice(from, Math.min(end < 0 ? text.length : end, from + 160));
}

/** Text in pieces, every second one a match. */
export function splitMatches(text: string, query: string) {
	const words = wordsOf(query).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	return words.length ? text.split(new RegExp(`(${words.join("|")})`, "gi")) : [text];
}
