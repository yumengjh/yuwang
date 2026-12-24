import { createStore } from "../data/store";

/**
 * How many pages stand side by side: notebooks, their notes, and a note on a
 * wide window; the first two in one column on a tablet; one page on a phone,
 * also when it lies on its side. By the screen and not the window's height,
 * which the keyboard takes from.
 */
const roomy = () => Math.min(screen.width, screen.height) >= 600;
const two = matchMedia("(min-width: 700px)");
const three = matchMedia("(min-width: 1080px)");
const count = () => (!roomy() ? 1 : three.matches ? 3 : two.matches ? 2 : 1);

const columns = createStore<1 | 2 | 3>(count());
for (const query of [two, three]) query.addEventListener("change", () => columns.set(count()));

/** The open note has the window to itself for now, whatever the setting says: its text is shown twice. */
export const alone = createStore(false);

/** Whether the text and its source have room beside each other, also on a phone that lies on its side. */
const wide = matchMedia("(min-width: 720px)");
const roomForTwo = createStore(wide.matches);
wide.addEventListener("change", () => roomForTwo.set(wide.matches));
export const useRoomForTwo = roomForTwo.use;

export const columnCount = columns.get;
export const useColumns = columns.use;
