import { type ReactNode, useEffect, useRef, useState } from "react";
import { platform } from "../platform";
import { leave, PageContext, type Route, sameRoute, usePlace } from "./router";

const LEAVE_MS = 340;
const EDGE = 24;

interface Page {
	key: number;
	route: Route;
	leaving: boolean;
	/** Opens; the pages the app starts with are simply there. */
	entering: boolean;
}

let keys = 0;

/**
 * Keep the pages still on the stack, add new ones, and let the others leave.
 * One that takes the place of another does not move, and neither does the first:
 * only what lies deeper comes in from the side.
 */
function merge(pages: Page[], stack: Route[], dragged: boolean): Page[] {
	const staying = pages.filter((page) => !page.leaving);
	const kept = stack.findIndex((route, i) => !staying[i] || !sameRoute(staying[i].route, route));
	const common = kept < 0 ? stack.length : kept;
	const next = [
		...staying.slice(0, common),
		...stack
			.slice(common)
			.map((route, i) => ({ key: keys++, route, leaving: false, entering: pages.length > 0 && common + i >= staying.length })),
	];
	const gone = common === stack.length && !dragged ? staying.slice(Math.max(1, common)) : [];
	return [...next, ...gone.map((page) => ({ ...page, leaving: true }))];
}

export function Stack({ stack, render }: { stack: Route[]; render(route: Route): ReactNode }) {
	const { overlay, dragged } = usePlace();
	const [seen, setSeen] = useState(stack);
	const [pages, setPages] = useState(() => merge([], stack, false));
	const root = useRef<HTMLDivElement>(null);
	const top = stack.length - 1;
	const latest = useRef(stack[top]);
	latest.current = stack[top];
	if (seen !== stack) {
		setSeen(stack);
		setPages(merge(pages, stack, dragged));
	}

	const leaving = pages.some((page) => page.leaving);
	useEffect(() => {
		if (!leaving) return;
		const timer = window.setTimeout(() => setPages((all) => all.filter((page) => !page.leaving)), LEAVE_MS);
		return () => window.clearTimeout(timer);
	}, [leaving]);

	const swipes = platform.edgeSwipeBack && stack.length > 1 && !overlay;
	useEffect(() => {
		if (swipes && root.current) return followEdge(root.current, () => leave(latest.current, { dragged: true }));
	}, [swipes]);

	return (
		<div ref={root} className="stack">
			{pages.map((page, i) => (
				<section
					key={page.key}
					className="page"
					data-place={page.leaving ? "leaving" : i === top ? "top" : "under"}
					data-entering={page.entering || undefined}
					inert={i !== top || overlay?.modal === true}
					onAnimationEnd={(e) => {
						// What was measured on the way in is off.
						if (e.target === e.currentTarget && !page.leaving) window.dispatchEvent(new Event("resize"));
					}}
				>
					<PageContext.Provider value={{ route: page.route, first: i === 0 }}>
						{render(page.route)}
					</PageContext.Provider>
				</section>
			))}
		</div>
	);
}

interface Dragged {
	top: HTMLElement;
	/** Moves along behind it; what does not, needs no naming. */
	under: HTMLElement | null;
}

function topPage(root: HTMLElement): Dragged | null {
	// Its own: the page under it may have pages in it as well.
	const top = root.querySelector<HTMLElement>(':scope > [data-place="top"]');
	const under = top?.previousElementSibling as HTMLElement | null;
	return top && under && { top, under };
}

/** Drag the top page away from the left edge, with the one under it in view. */
export function followEdge(root: HTMLElement, goBack: () => void, find = topPage) {
	let start: { x: number; y: number; at: number } | null = null;
	let pages: Dragged | null = null;
	let x = 0;

	const move = (dx: number, smooth: boolean) => {
		if (!pages) return;
		const part = dx / root.clientWidth;
		for (const [el, to] of [
			[pages.top, `translateX(${dx}px)`],
			[pages.under, `translateX(${-28 * (1 - part)}%)`],
		] as const) {
			if (!el) continue;
			el.style.visibility = "visible";
			el.style.animation = "none";
			el.style.transition = smooth ? "transform .28s cubic-bezier(.2,.9,.25,1)" : "none";
			el.style.transform = to;
		}
	};
	const reset = () => {
		if (!pages) return;
		for (const el of [pages.top, pages.under]) {
			if (!el) continue;
			el.style.visibility = "";
			el.style.transition = "";
			el.style.transform = "";
		}
		root.removeAttribute("data-dragging");
		pages = null;
	};

	const onStart = (e: TouchEvent) => {
		const touch = e.touches[0];
		const target = e.target as Element;
		start = null;
		if (pages || e.touches.length !== 1 || touch.clientX - root.getBoundingClientRect().left > EDGE) return;
		// The handle of a text selection may be there, or the corner of an image: those are for the note.
		if (!getSelection()?.isCollapsed || target.closest(".fo-range-grip, .fo-image-corner")) return;
		start = { x: touch.clientX, y: touch.clientY, at: e.timeStamp };
	};
	const onMove = (e: TouchEvent) => {
		if (!start) return;
		const touch = e.touches[0];
		x = Math.max(0, touch.clientX - start.x);
		if (!pages) {
			if (Math.abs(touch.clientY - start.y) > Math.max(8, x)) {
				start = null;
				return;
			}
			if (x < 8) return;
			const found = find(root);
			if (!found) return;
			(document.activeElement as HTMLElement | null)?.blur();
			pages = found;
			root.setAttribute("data-dragging", "");
		}
		e.preventDefault();
		move(x, false);
	};
	const onEnd = (e: TouchEvent) => {
		if (!start || !pages) return;
		const speed = x / Math.max(1, e.timeStamp - start.at);
		const goes = e.type === "touchend" && (x > root.clientWidth * 0.4 || (speed > 0.5 && x > 30));
		start = null;
		move(goes ? root.clientWidth : 0, true);
		window.setTimeout(() => {
			if (goes) goBack();
			// Going back is not immediate; hold the page out of sight until then.
			window.setTimeout(reset, goes ? 60 : 0);
		}, 280);
	};
	root.addEventListener("touchstart", onStart, { passive: true });
	root.addEventListener("touchmove", onMove, { passive: false });
	root.addEventListener("touchend", onEnd);
	root.addEventListener("touchcancel", onEnd);
	return () => {
		root.removeEventListener("touchstart", onStart);
		root.removeEventListener("touchmove", onMove);
		root.removeEventListener("touchend", onEnd);
		root.removeEventListener("touchcancel", onEnd);
	};
}
