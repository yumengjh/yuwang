import type { FolioAPI, ReviewDecision } from "@yumg/yueditor/react";
import { countPlaces, decided, loadRequests, onRequests, setsOf } from "./requests";

const keyOf = (request: string, change: string) => `${request}/${change}`;

/**
 * What AI tools want to change in the note that is open: shown in its editor,
 * where it is decided on. Goes along when more comes, or another device decides.
 */
export function followRequests(
	api: FolioAPI,
	noteId: string,
	options: {
		/** Marked in the text from the beginning, or only at its side. */
		open: boolean;
		/** The page goes along with what comes while the note is open. */
		follow(): boolean;
		/** Something came while the note was open. */
		onCome(by: string, count: number): void;
	},
) {
	/** The changes the editor has, by request. */
	let shown = new Set<string>();
	let begun = false;

	const onDecide = ({ set, changes, ...rest }: ReviewDecision) => {
		// What the user wrote meanwhile is in the note, and nobody waits for an answer.
		if (set === "own") return;
		for (const change of changes)
			if (rest.accepted === null) shown.add(keyOf(set, change));
			else shown.delete(keyOf(set, change));
		decided({ set, changes, ...rest });
	};

	const look = () => {
		const sets = setsOf(noteId);
		const now = new Set(sets.flatMap(({ id, changes }) => changes.map((change) => keyOf(id, change.id))));
		const came = sets.map((set) => ({ ...set, changes: set.changes.filter(({ id }) => !shown.has(keyOf(set.id, id))) }));
		const more = came.filter(({ changes }) => changes.length);
		if (!more.length && now.size === shown.size) return;
		shown = now;
		// Not over what is just being written.
		const open = begun ? Boolean(api.review.getState()?.open) : options.open;
		// The first time it goes to the first one, and stays there.
		void api.review.show(sets, { open, look: "auto", follow: begun && options.follow(), onDecide });
		if (begun && !open && more.length)
			options.onCome(
				more[more.length - 1].by,
				more.reduce((sum, { changes }) => sum + countPlaces(changes), 0),
			);
	};

	let off = () => {};
	let over = false;
	void loadRequests()
		.then(() => {
			if (over) return;
			look();
			begun = true;
			off = onRequests(look);
		})
		.catch(console.error);
	return () => {
		over = true;
		off();
	};
}
