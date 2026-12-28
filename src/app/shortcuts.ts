import { toast } from "@yumg/float-glass/react";
import { useEffect } from "react";
import { getLibrary } from "../data/library";
import { changeSettings, settings } from "../data/settings";
import { withMod } from "../platform/keys";
import { newNote } from "../screens/Home";
import { showShortcuts } from "../screens/Shortcuts";
import { notePanel } from "../screens/NotePanel";
import { ALL_NOTES, closeOverlay, isCovered, push, topScreen } from "./router";

const dark = matchMedia("(prefers-color-scheme: dark)");

function switchTheme() {
	const { theme } = settings.get();
	const next = (theme === "auto" ? dark.matches : theme === "dark") ? "light" : "dark";
	changeSettings({ theme: next });
	toast(next === "dark" ? "深色" : "浅色");
}

/** The panel of the note that is in front. */
const panel = () => (topScreen() === "note" ? notePanel.current : null);

function searchNotes() {
	const inNote = panel();
	if (inNote) return inNote.search();
	const field = () =>
		[...document.querySelectorAll<HTMLInputElement>(".ui-search input")].filter((each) => !each.closest("[inert]")).at(-1);
	const there = field();
	if (there) return there.focus();
	// No list is in front.
	push(ALL_NOTES);
	requestAnimationFrame(() => field()?.focus());
}

/** By the place of the key: Chinese keyboards and ⌥ write something else with it. */
const KEYS: Record<string, () => void> = {
	"KeyN alt": () => push(newNote(getLibrary().notebooks, settings.get().defaultNotebook)),
	"KeyF shift": searchNotes,
	Backslash: () => panel()?.toggle(),
	"KeyL shift": switchTheme,
	Comma: () => push({ screen: "settings" }),
};

/** What works on every page; the ones for writing are the editor's own. */
export function useAppShortcuts() {
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (!withMod(e) || e.isComposing) return;
			const covered = isCovered();
			let run: (() => void) | undefined;
			if (e.code === "Slash" && !e.altKey && !e.shiftKey)
				// Not over a question that waits for its answer.
				run = document.querySelector(".ui-sheet") ? () => closeOverlay() : covered ? undefined : showShortcuts;
			else if (!covered) run = KEYS[[e.code, e.altKey && "alt", e.shiftKey && "shift"].filter(Boolean).join(" ")];
			if (!run) return;
			// Before the editor, which has a list of its own.
			e.preventDefault();
			e.stopPropagation();
			run();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, []);
}
