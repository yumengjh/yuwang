/** Something for the system to say at a time, also when the app is not running. */
export interface Notice {
	id: string;
	title: string;
	body?: string;
	/** By the clock wherever one is: once, or every day, or every week on one day (0 for Sunday). */
	when: { at: string } | { time: string; weekday?: number };
	buttons?: {
		id: string;
		label: string;
		/** It comes again after so many minutes; the app hears nothing of it. */
		again?: number;
		/** Only for who can unlock the phone. */
		unlocked?: boolean;
	}[];
}
/** `action`: "open", or the id of a button. */
export interface Answer {
	id: string;
	action: string;
}
export interface Notifier {
	/** How many the system takes at a time. */
	most: number;
	/** In place of all there were. `known`: those that still hold; what was sent for others is taken back. */
	set(notices: Notice[], known: string[]): Promise<void>;
	permission(): Promise<"granted" | "denied" | "ask">;
	/** The system's question; it is only asked once. */
	ask(): Promise<"granted" | "denied" | "ask">;
	openSettings(): void;
	/** Each until it was seen to, also those that started the app. */
	onAnswer(listener: (answer: Answer) => Promise<void>): void;
}

/**
 * Everything that differs between systems. Screens never ask which system they
 * run on: they use this, and look the same everywhere.
 */
export interface Platform {
	name: "ios" | "android" | "web" | "desktop";
	/** Opened from an address, also on a computer that is not one's own: a note can be written there with a code. */
	visits?: boolean;
	/** The phone's own emoji are Android's already: no font for them, and no setting. */
	androidEmoji?: boolean;
	/** Pages can be dragged back from the left edge; Android has its own gesture. */
	edgeSwipeBack: boolean;
	/** Where `what` is, and what takes it away, for the settings. */
	kept(what: string): string;
	/** The system draws the status bar: its colors have to fit the app's theme. */
	setTheme(theme: "auto" | "light" | "dark"): void;
	/** Offer a file to other apps, to save or send: a web view has no downloads. */
	shareFile(file: File): Promise<void>;
	/** More than this many characters are too much for the clipboard: pictures inside a text soon are. */
	mostCopied?: number;
	/** Offer some text to other apps. */
	shareText(text: string): Promise<void>;
	/** Find the subject of a picture: a PNG of the same size, the rest transparent; null without one. */
	cutout?(image: Blob): Promise<Blob | null>;
	/** The page as it is on the screen now, for glass that bends it. */
	picture?(): Promise<Blob>;
	/** Felt by the finger that goes on to another item of a menu. */
	tick?(): void;
	/** Keep `--keyboard` the height of what the keyboard covers, where it covers the page. */
	followKeyboard?(): void;
	/** Where the page does not reach the edges of the screen, and is told otherwise. */
	fitSafeArea?(): void;
	/** A widget asks for a new note or to-do; also when that is what started the app. */
	onWidget?(open: (what: "note" | "todo") => void): void;
	/** Notifications at a time. Without: this device only shows when something is due. */
	notifier?: Notifier;
	/** The app is about to end: hand over what is not written yet, and wait for `saved`. */
	onQuit?(saved: () => Promise<void>): void;
	/** Android's back button. `goBack` says false when there is nothing to go back to. */
	onBackButton?(goBack: () => boolean): void;
}
