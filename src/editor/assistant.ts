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
