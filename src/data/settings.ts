import { platform } from "../platform";
import { GUEST } from "./guest";
import { createStore } from "./store";

/** The editor's, by the names it has for them. */
export const FONTS = [
	["sans", "系统"],
	["pingfang", "苹方"],
	["serif", "宋体"],
	["fangsong", "仿宋"],
	["kai", "楷体"],
	["mono", "等宽"],
] as const;
export type Font = (typeof FONTS)[number][0];
export const FONT_NAMES = new Map<string, string>(FONTS);
/** The device has nothing like them, or not on a phone: their files are needed. */
export const needsFiles = (font: string) => font !== "sans" && font !== "pingfang";

/** Of headings; the editor's `TEXT_WEIGHTS`. */
export const WEIGHTS = [
	[300, "细"],
	[400, "常规"],
	[500, "中等"],
	[700, "粗"],
] as const;
export const WEIGHT_NAMES = new Map<number, string>(WEIGHTS);
/** Of tables that are put in from now on. */
export const BORDERS = [
	["all", "全部边框"],
	["inner", "仅内边框"],
	["outer", "仅外边框"],
	["none", "无边框"],
] as const;

/** With "follow" first, they are also what a note can have of its own. */
export const TEXT_SIZES = [
	["small", "小"],
	["medium", "标准"],
	["large", "大"],
] as const;
export const TEXT_WIDTHS = [
	["standard", "标准"],
	["full", "铺满"],
] as const;
export const INDENTS = [
	["first", "首行"],
	["all", "整段"],
] as const;
export const READING_PLACES = [
	["off", "关闭"],
	["device", "这台设备"],
	["all", "所有设备"],
] as const;
export const OUTLINES = [
	["list", "展开"],
	["dashes", "短横"],
	["off", "关闭"],
] as const;
export const SIDES = [
	["left", "左侧"],
	["right", "右侧"],
] as const;

export interface Settings {
	theme: "auto" | "light" | "dark";
	/** Notifications say what the to-do is, also on the lock screen. */
	noticeText: boolean;
	/** Off: what floats is solid, for clearer reading and older phones. */
	glass: boolean;
	/** Menus bend what lies behind them; only with `glass`, and where the system gives a picture of the page. */
	liquidGlass: boolean;
	/** How much is seen through that glass, in percent: one of `LEVELS`. */
	clear: number;
	/** Of the light under the mouse or the finger on that glass, in percent: one of `LEVELS`. */
	light: number;
	/** Pulling the toolbar down puts the keyboard away. */
	pullDown: boolean;
	/** Where the tools for a mouse are; with a finger they are above the keyboard. */
	toolbar: "top" | "bottom" | "none";
	/** With a mouse: the small one over selected text. */
	inlineToolbar: boolean;
	/** With a mouse: how much is written, in the corner of a note. */
	counter: boolean;
	/** While changes are shown in a note, what is written there is marked as well. */
	markOwn: boolean;
	/** A note opens with what an AI tool asks for marked in the text, or only at its side. */
	showRequests: boolean;
	/** The page goes along from one to the next as they come. */
	followRequests: boolean;
	/** What is said about each change is beside it, where there is room; else only about the current one. */
	allNotes: boolean;
	/** Lines from the words to what is said about them: to all of it, or only to the current one. */
	allLines: boolean;
	/** All but the paragraph being written fades. */
	focusMode: boolean;
	/** The assistant in notes: marks, and the conversation beside the text. */
	assistant: boolean;
	/** The line being written stays at the same height. */
	typewriter: boolean;
	/** A little air between Chinese and Latin letters or digits; the text itself has none. */
	spacing: boolean;
	/** Of the text; a note can have its own, see `Note.font`. */
	font: Font;
	/** How heavy headings are: one of `WEIGHTS`. */
	headingWeight: number;
	/** The lines of a table that is put in: one of `BORDERS`. */
	tableBorders: (typeof BORDERS)[number][0];
	/** Whether a note opens where it was left, and whether the other devices are told. */
	readingPlace: "off" | "device" | "all";
	/** What Tab does to a paragraph: its first line moves in, or all of it. */
	paragraphIndent: "first" | "all";
	/** With a finger: a few tools stay at the bottom while there is no keyboard. */
	restingTools: boolean;
	/** Android's emoji on every phone, or the phone's own. */
	emoji: "android" | "system";
	textSize: "small" | "medium" | "large";
	/** Of the code in blocks, in px: one of `CODE_SIZES`. */
	codeSize: number;
	/** Where pages stand side by side: easy to read, or all the width there is. */
	textWidth: "standard" | "full";
	/** The headings of a note beside its text, where there is room: all of them, a dash for each, or none. */
	outlineView: (typeof OUTLINES)[number][0];
	/** Where the headings and the other notes come out without that room. Their button is on that side. */
	drawerSide: (typeof SIDES)[number][0];
	/** Where there is room beside the text of a note, the other notes stay there. */
	panelOpen: boolean;
	/** Which of the two was chosen in the drawer last. */
	panelTab: "outline" | "notes";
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
	/** Marks, conversations, and what the assistant remembers. */
	syncAgent: boolean;
	/** The keys of its models, and of the services it uses. Apart from the others: whoever has them can spend money. */
	syncModelKeys: boolean;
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
/** What a note can have otherwise than the settings say, by the same names. Missing in a note: as they say. */
const OWN = ["textSize", "textWidth", "paragraphIndent", "tableBorders", "readingPlace"] as const;
export type OwnSettings = { [K in (typeof OWN)[number]]?: Settings[K] };
export const ownOf = (of: OwnSettings): OwnSettings => Object.fromEntries(OWN.flatMap((name) => (of[name] === undefined ? [] : [[name, of[name]]])));
/** From a file, which can come from anybody. */
export const takeOwn = (said: Record<string, unknown>) =>
	ownOf(Object.fromEntries(OWN.map((name) => [name, (CHOICES[name] as readonly unknown[]).includes(said[name]) ? said[name] : undefined])) as OwnSettings);

export const LEVELS: readonly number[] = [50, 75, 100, 125, 150, 175, 200];
export const CODE_SIZES: readonly number[] = [10, 11, 12, 13, 14, 15, 16, 17, 18];

const defaults: Settings = {
	theme: "auto",
	noticeText: false,
	glass: true,
	liquidGlass: false,
	clear: 100,
	light: 100,
	pullDown: true,
	toolbar: "top",
	inlineToolbar: true,
	counter: true,
	markOwn: true,
	allNotes: true,
	allLines: false,
	showRequests: true,
	followRequests: true,
	focusMode: false,
	assistant: true,
	typewriter: false,
	spacing: true,
	font: "sans",
	headingWeight: 700,
	tableBorders: "all",
	readingPlace: "all",
	paragraphIndent: "first",
	restingTools: true,
	emoji: "android",
	textSize: "medium",
	codeSize: 13,
	textWidth: "standard",
	outlineView: "list",
	drawerSide: "left",
	panelOpen: false,
	panelTab: "outline",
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
	syncAgent: true,
	syncModelKeys: false,
	syncConflicts: "merge",
	startPage: "home",
	startNotebook: null,
	startNote: null,
	defaultNotebook: null,
	todoNote: null,
};

/** What it was called until there was one for every px. */
const CODE_WAS: Record<string, number> = { small: 12, medium: 13, large: 16 };
/** Settings as they were kept, or put into a file, by an older version. */
const upToDate = (all: Record<string, unknown>) =>
	typeof all.codeSize === "string" ? { ...all, codeSize: CODE_WAS[all.codeSize] ?? defaults.codeSize } : all;

function read(): Settings {
	if (GUEST) return defaults;
	try {
		return { ...defaults, ...upToDate(JSON.parse(localStorage.getItem(KEY) ?? "{}")) };
	} catch {
		return defaults;
	}
}

/** The files of 宋体, 仿宋 and 楷体 for phones, which have few of them; what a device has goes first. */
export const loadFont = () => import("@yumg/yuedoc-fonts/style.css");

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

/* Into a file and back. */

/** Of this device: where it is synced to, and how its windows stand. */
const STAYS = new Set<keyof Settings>([
	"syncServer",
	"syncKey",
	"syncMode",
	"syncStickers",
	"syncVersions",
	"syncAgent",
	"syncModelKeys",
	"syncConflicts",
	"panelOpen",
	"panelTab",
	"todoView",
]);
const CHOICES: { [K in keyof Settings]?: readonly Settings[K][] } = {
	theme: ["auto", "light", "dark"],
	toolbar: ["top", "bottom", "none"],
	font: FONTS.map(([name]) => name),
	headingWeight: WEIGHTS.map(([weight]) => weight),
	tableBorders: BORDERS.map(([name]) => name),
	readingPlace: ["off", "device", "all"],
	paragraphIndent: ["first", "all"],
	emoji: ["android", "system"],
	textSize: ["small", "medium", "large"],
	codeSize: CODE_SIZES,
	clear: LEVELS,
	light: LEVELS,
	textWidth: ["standard", "full"],
	outlineView: OUTLINES.map(([view]) => view),
	drawerSide: SIDES.map(([side]) => side),
	sort: ["updated", "created", "title"],
	view: ["list", "gallery"],
	startPage: ["home", "notes", "notebook", "note"],
};
const movable = (Object.keys(defaults) as (keyof Settings)[]).filter((name) => !STAYS.has(name));

export const portableSettings = () => Object.fromEntries(movable.map((name) => [name, settings.get()[name]]));
/** Only what there is, and as what it is: it may come from anybody. */
export function takeSettings(found: unknown) {
	if (!found || typeof found !== "object") return;
	const all = upToDate(found as Record<string, unknown>);
	const fits = (name: keyof Settings) => {
		const next = all[name];
		if (typeof defaults[name] === "boolean") return typeof next === "boolean";
		const choices = CHOICES[name] as readonly unknown[] | undefined;
		return choices ? choices.includes(next) : next === null || typeof next === "string";
	};
	changeSettings(Object.fromEntries(movable.filter(fits).map((name) => [name, all[name]])));
}
