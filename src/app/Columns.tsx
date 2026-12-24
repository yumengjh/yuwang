import { type ReactNode, useMemo } from "react";
import { useLibrary } from "../data/library";
import { useColumns } from "./columnCount";
import { ALL_NOTES, DEPTH, type Route, usePlace } from "./router";
import { Stack } from "./Stack";

const HOME: Route = { screen: "home" };

/** The pages: one over the other on a phone, side by side where there is room. */
export function Columns({ render, nothing }: { render(route: Route): ReactNode; /** Where no note is open. */ nothing: ReactNode }) {
	const { stack } = usePlace();
	const { notebooks } = useLibrary();
	const columns = useColumns();
	const [lists, open] = useMemo(() => {
		const there = (route: Route) =>
			route.screen !== "notes" || !route.notebookId || notebooks.some((each) => each.id === route.notebookId);
		return [
			stack.filter((route) => DEPTH[route.screen] === 1 && there(route)),
			stack.filter((route) => DEPTH[route.screen] > 1),
		];
	}, [stack, notebooks]);
	const first = useMemo(() => (columns === 3 ? [HOME] : [HOME, ...lists]), [columns, lists]);
	const second = useMemo(() => (lists.length ? lists : [ALL_NOTES]), [lists]);

	if (columns === 1) return <Stack stack={stack} render={render} />;
	return (
		<div className="columns" data-columns={columns}>
			<Stack stack={first} render={render} />
			{columns === 3 ? <Stack stack={second} render={render} /> : null}
			<div className="open-page">
				{open.length ? null : nothing}
				<Stack stack={open} render={render} />
			</div>
		</div>
	);
}
