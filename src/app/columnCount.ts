import { createStore } from "../data/store";

/**
 * Whether the notebooks stay beside the lists, or one page takes the place of
 * the other as on a phone, also when it lies on its side. By the screen and not
 * the window's height, which the keyboard takes from.
 */
const roomy = () => Math.min(screen.width, screen.height) >= 600;
const two = matchMedia("(min-width: 700px)");
const count = () => (roomy() && two.matches ? 2 : 1);

const columns = createStore<1 | 2>(count());
two.addEventListener("change", () => columns.set(count()));

/** Whether the text and its source have room beside each other, also on a phone that lies on its side. */
const wide = matchMedia("(min-width: 720px)");
const roomForTwo = createStore(wide.matches);
wide.addEventListener("change", () => roomForTwo.set(wide.matches));
export const useRoomForTwo = roomForTwo.use;

export const columnCount = columns.get;
export const useColumns = columns.use;
