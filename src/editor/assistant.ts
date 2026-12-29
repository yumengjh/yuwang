import { createAgent } from "@yumg/yueagent";
import "@yumg/yueagent/style.css";
import { toolUse } from "./agents";

/**
 * Marks in the text, and a conversation about the note beside it. What it keeps
 * goes into `storage` (storage.ts) and is synced from there; what one asks goes
 * from this device to the model one has chosen, not through the server.
 */
export const createAssistant = (noteId: string, allLines: boolean) =>
	createAgent({ doc: noteId, lines: allLines ? "all" : "current", chat: { toolUse } });

/** Said on another page, for the assistant of a note that is still to open. */
export interface Asked {
	text: string;
	prompt: string;
}
const asked = new Map<string, Asked>();
export const askIn = (noteId: string, what: Asked) => void asked.set(noteId, what);
export const isAsked = (noteId: string) => asked.has(noteId);
/** Once: a note opened again later does not say it again. */
export function takeAsked(noteId: string) {
	const what = asked.get(noteId);
	asked.delete(noteId);
	return what;
}
