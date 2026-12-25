import { platform } from "../platform";
import { GUEST } from "./guest";
import { createStore } from "./store";

export interface Settings {
	theme: "auto" | "light" | "dark";
	/** Notifications say what the to-do is, also on the lock screen. */
	noticeText: boolean;
	/** Off: what floats is solid, for clearer reading and older phones. */
	glass: boolean;
	/** Pulling the toolbar down puts the keyboard away. */
	pullDown: boolean;
	/** Where the tools for a mouse are; with a finger they are above the keyboard. */
	toolbar: "top" | "bottom" | "none";
	/** With a mouse: the small one over selected text. */
	inlineToolbar: boolean;
	/** With a mouse: how much is written, in the corner of a note. */
	counter: boolean;
	/** All but the paragraph being written fades. */
	/** While changes are shown in a note, what is written there is marked as well. */
	markOwn: boolean;
	/** A note opens with what an AI tool asks for marked in the text, or only at its side. */
	showRequests: boolean;
	/** What is said about each change is beside it, where there is room; else only about the current one. */
	allNotes: boolean;
	focusMode: boolean;
	/** The line being written stays at the same height. */
	typewriter: boolean;
	/** A little air between Chinese and Latin letters or digits; the text itself has none. */
	spacing: boolean;
	font: "sans" | "serif";
	/** Android's emoji on every phone, or the phone's own. */
	emoji: "android" | "system";
	textSize: "small" | "medium" | "large";
	/** Of the code in blocks. */
	codeSize: "small" | "medium" | "large";
	/** Where pages stand side by side: easy to read, or all the width there is. */
	textWidth: "standard" | "full";
	/** There as well: an open note has the window to itself. */
	listsHidden: boolean;
	/** Where the outline has room beside the text, it is put away. */
	outlineHidden: boolean;
	sort: "updated" | "created" | "title";
	/** Headings such as "昨天" between the notes. */
	groupByDate: boolean;
	view: "list" | "gallery";
	/** The list that was open on the page of all to-dos. */
	todoView: "today" | "important" | "planned" | "all";
	/** Notes open to read; one can be set apart from this, see `isReadOnly`. */
	readOnly: boolean;
	/** The server that keeps the devices in step, and the key for it. Empty: none. */
	syncServer: string;
	syncKey: string;
	/** By itself, when asked, or not at all for now. The server stays connected. */
	syncMode: "auto" | "manual" | "off";
	/** Besides the notes. */
	syncStickers: boolean;
	syncVersions: boolean;
	/** A paragraph changed on two devices: both stay in the note, or what was here becomes a note of its own. */
	syncConflicts: "merge" | "copy";
	/** What the app opens with: the notebooks, all notes, those of `startNotebook`, or the note `startNote`. */
	startPage: "home" | "notes" | "notebook" | "note";
	startNotebook: string | null;
	startNote: string | null;
	/** Where notes started from "all notes" go; the first notebook when unset. */
	defaultNotebook: string | null;
	/** The note that to-dos written down on their page go into; unset, see `inboxOf`. */
	todoNote: string | null;
}

/** From the app's first name; it stays, or the settings would be lost. */
const KEY = "yuwanglu:settings";
const defaults: Settings = {
	theme: "auto",
	noticeText: false,
	glass: true,
	pullDown: true,
	toolbar: "top",
	inlineToolbar: true,
	counter: true,
	markOwn: true,
	allNotes: true,
	showRequests: true,
	focusMode: false,
	typewriter: false,
	spacing: true,
	font: "sans",
	emoji: "android",
	textSize: "medium",
	codeSize: "medium",
	textWidth: "standard",
	listsHidden: false,
	outlineHidden: false,
	sort: "updated",
	groupByDate: true,
	view: "list",
	todoView: "today",
	readOnly: false,
	syncServer: "",
	syncKey: "",
	syncMode: "auto",
	syncStickers: true,
	syncVersions: true,
	syncConflicts: "merge",
	startPage: "home",
	startNotebook: null,
	startNote: null,
	defaultNotebook: null,
	todoNote: null,
};

function read(): Settings {
	if (GUEST) return defaults;
	try {
		return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
	} catch {
		return defaults;
	}
}

/** The font for emoji, or none where the phone's own are wanted. */
export const emojiFont = (emoji: Settings["emoji"]) =>
	emoji === "android" && !platform.androidEmoji ? "Folio Emoji" : undefined;

export const settings = createStore(read());
export const useSettings = settings.use;
// Changed in another tab: this one would write the old ones back.
window.addEventListener("storage", (e) => {
	if (e.key === KEY && !GUEST) settings.set(read());
});
export function changeSettings(part: Partial<Settings>) {
	settings.set({ ...settings.get(), ...part });
	if (GUEST) return;
	try {
		localStorage.setItem(KEY, JSON.stringify(settings.get()));
	} catch {
		// Private mode or a full disk: the choice holds until the app closes.
	}
}
