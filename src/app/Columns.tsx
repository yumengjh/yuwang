import { type ReactNode, useMemo } from "react";
import { findNotebook, useLibrary } from "../data/library";
import { useColumns } from "./columnCount";
import { ALL_NOTES, DEPTH, type Route, usePlace } from "./router";
import { Stack } from "./Stack";

const HOME: Route = { screen: "home" };
const SIDE = [HOME];

/**
 * The pages, one over the other. Where there is room, the first one and the
 * lists lie side by side as one page, and an open note, or a timetable, comes in
 * over both.
 */
export function Columns({ render }: { render(route: Route): ReactNode }) {
	const { stack } = usePlace();
	const { notebooks } = useLibrary();
	const columns = useColumns();
	const [beside, over] = useMemo(() => {
		const there = (route: Route) =>
			route.screen !== "notes" || !route.notebookId || Boolean(findNotebook(route.notebookId));
		const rest = stack.filter((route) => DEPTH[route.screen] > 0 && there(route));
		const note = rest.findIndex((route) => DEPTH[route.screen] === DEPTH.note);
		const lists = note < 0 ? rest : rest.slice(0, note);
		return [
			lists.length && DEPTH[lists[0].screen] === 1 ? lists : [ALL_NOTES, ...lists],
			[HOME, ...(note < 0 ? [] : rest.slice(note))],
		];
	}, [stack, notebooks]);

	if (columns === 1) return <Stack stack={stack} render={render} />;
	return (
		<Stack
			stack={over}
			render={(route) =>
				route === HOME ? (
					<div className="columns">
						<Stack stack={SIDE} render={render} />
						<Stack stack={beside} render={render} />
					</div>
				) : (
					render(route)
				)
			}
		/>
	);
}
