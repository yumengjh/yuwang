import { platform } from "../platform";

/** Where a computer that is not one's own opens a single note: docs/write-elsewhere.md. */
export const PAIR = "#pair";

/**
 * This page is such a computer's. Decided once, as it loads: then nothing is
 * read from the browser or left in it.
 */
export const GUEST = !!platform.visits && location.hash === PAIR;

/** Load the page anew, as a guest or as the app. */
export function reopen(guest: boolean) {
	history.replaceState(null, "", guest ? `/${PAIR}` : "/");
	location.reload();
}
