import { platform } from "../platform";
import { createStore } from "./store";

export interface Settings {
	theme: "auto" | "light" | "dark";
	/** Off: what floats is solid, for clearer reading and older phones. */
	glass: boolean;
	/** Pulling the toolbar down puts the keyboard away. */
	pullDown: boolean;
	font: "sans" | "serif";
	/** Android's emoji on every phone, or the phone's own. */
	emoji: "android" | "system";
	textSize: "small" | "medium" | "large";
	sort: "updated" | "created" | "title";
	/** Headings such as "昨天" between the notes. */
	groupByDate: boolean;
	view: "list" | "gallery";
	/** Where notes started from "all notes" go; the first notebook when unset. */
	defaultNotebook: string | null;
}

/** From the app's first name; it stays, or the settings would be lost. */
const KEY = "yuwanglu:settings";
const defaults: Settings = {
	theme: "auto",
	glass: true,
	pullDown: true,
	font: "sans",
	emoji: "android",
	textSize: "medium",
	sort: "updated",
	groupByDate: true,
	view: "list",
	defaultNotebook: null,
};

function read(): Settings {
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
export function changeSettings(part: Partial<Settings>) {
	settings.set({ ...settings.get(), ...part });
	try {
		localStorage.setItem(KEY, JSON.stringify(settings.get()));
	} catch {
		// Private mode or a full disk: the choice holds until the app closes.
	}
}
