import { pageInk } from "@yumg/yueboard/page";
import "@yumg/yueboard/style.css";
import { coverScreen } from "../app/router";

/** Pens over the text of a note. What draws loads when one first does. */
export const ink = pageInk();

/** Android's back button reaches the app: it leaves the drawing, not the note. */
let uncover: (() => unknown) | null = null;
export const inkCover = {
	onOpen(close: () => void) {
		uncover?.();
		uncover = coverScreen(close);
	},
	onClose() {
		uncover?.();
		uncover = null;
	},
};
