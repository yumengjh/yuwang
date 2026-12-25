import { useLayoutEffect, useRef } from "react";

/** The tools for a mouse are in the row of the page's own buttons, between them. */
export function useToolsRoom() {
	const page = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		for (const side of ["left", "right"]) {
			const buttons = page.current?.querySelector<HTMLElement>(`:scope > .ui-layer > .ui-top-${side}`);
			page.current?.style.setProperty(`--ui-tools-${side}`, `${buttons ? buttons.offsetWidth + 20 : 12}px`);
		}
	});
	return page;
}
