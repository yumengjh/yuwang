import { type ReactNode, useEffect, useMemo, useRef } from "react";
import { findNotebook, useLibrary } from "../data/library";
import { changeSettings, settings, useSettings } from "../data/settings";
import { alone, useColumns } from "./columnCount";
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
			route.screen !== "notes" || !route.notebookId || Boolean(findNotebook(route.notebookId));
		return [
			stack.filter((route) => DEPTH[route.screen] === 1 && there(route)),
			stack.filter((route) => DEPTH[route.screen] > 1),
		];
	}, [stack, notebooks]);
	const first = useMemo(() => (columns === 3 ? [HOME] : [HOME, ...lists]), [columns, lists]);
	const second = useMemo(() => (lists.length ? lists : [ALL_NOTES]), [lists]);

	const { listsHidden } = useSettings();
	const noted = columns > 1 && open.some((route) => route.screen === "note");
	const byItself = alone.use();
	const whole = noted && (listsHidden || byItself);
	useEffect(() => {
		if (!noted) return;
		const onKey = (e: KeyboardEvent) => {
			// By its place: with a Chinese keyboard the key writes "、".
			if (e.code !== "Backslash" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
			e.preventDefault();
			if (alone.get()) return;
			changeSettings({ listsHidden: !settings.get().listsHidden });
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [noted]);
	const before = useRef(whole);
	useEffect(() => {
		if (before.current === whole) return;
		before.current = whole;
		// The window has the same size, and the pages have not.
		window.dispatchEvent(new Event("resize"));
	}, [whole]);

	if (columns === 1) return <Stack stack={stack} render={render} />;
	return (
		<div className="columns" data-columns={columns} data-whole={whole || undefined}>
			<Stack stack={first} render={render} />
			{columns === 3 ? <Stack stack={second} render={render} /> : null}
			<div className="open-page">
				{open.length ? null : nothing}
				<Stack stack={open} render={render} />
			</div>
		</div>
	);
}
