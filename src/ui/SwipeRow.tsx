import { type MouseEvent, type PointerEvent, type ReactNode, useEffect, useRef } from "react";
import { showOverlay } from "../app/router";
import { Icon } from "./Icon";
import { type Anchor, at, from, Menu, type MenuItem } from "./Overlay";

const WIDTH = 68;
const LONG_PRESS_MS = 500;
/** Farther than this a finger is dragging. */
const SLOP = 8;
let close: (() => void) | null = null;

export interface RowAction extends Omit<MenuItem, "run"> {
	/** The word under the icon, where there is little room. */
	short: string;
	run(anchor: Anchor): void;
}

/** A row that shows its actions when pushed to the left, or as a menu on a long press. */
export function SwipeRow(props: { label: string; actions: RowAction[]; onClick(): void; children: ReactNode }) {
	const row = useRef<HTMLDivElement>(null);
	const drag = useRef<{ x: number; y: number; from: number; on: boolean } | null>(null);
	const offset = useRef(0);
	const moved = useRef(false);
	const press = useRef(0);
	const full = props.actions.length * WIDTH;
	useEffect(() => () => window.clearTimeout(press.current), []);

	const slide = (to: number, smooth: boolean) => {
		offset.current = to;
		const el = row.current;
		if (!el) return;
		el.toggleAttribute("data-sliding", !smooth);
		el.toggleAttribute("data-open", to < 0);
		el.style.setProperty("--slide-by", `${to}px`);
	};
	const shut = () => {
		slide(0, true);
		if (close === shut) close = null;
	};
	const openMenu = (x: number, y: number) => {
		window.clearTimeout(press.current);
		if (moved.current) return;
		moved.current = true;
		drag.current = null;
		const anchor = at(x, y);
		const groups = [props.actions.filter((a) => !a.danger), props.actions.filter((a) => a.danger)];
		showOverlay(
			<Menu
				anchor={anchor}
				label={props.label}
				groups={groups
					.filter((group) => group.length)
					.map((group) => group.map((action) => ({ ...action, run: () => action.run(anchor) })))}
			/>,
		);
	};

	const onDown = (e: PointerEvent) => {
		moved.current = false;
		if (offset.current === 0 && close) {
			// The first touch elsewhere only closes the open row.
			close();
			close = null;
			moved.current = true;
			return;
		}
		if (e.button !== 0) return;
		const { clientX: x, clientY: y } = e;
		drag.current = { x, y, from: offset.current, on: false };
		window.clearTimeout(press.current);
		if (e.pointerType !== "mouse" && offset.current === 0)
			press.current = window.setTimeout(() => openMenu(x, y), LONG_PRESS_MS);
	};
	const onMove = (e: PointerEvent<HTMLButtonElement>) => {
		const now = drag.current;
		if (!now) return;
		const dx = e.clientX - now.x;
		const dy = e.clientY - now.y;
		if (!now.on) {
			if (Math.hypot(dx, dy) > SLOP) window.clearTimeout(press.current);
			if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(dy)) return;
			now.on = true;
			moved.current = true;
			e.currentTarget.setPointerCapture(e.pointerId);
		}
		const to = Math.min(0, now.from + dx);
		slide(to < -full ? -full + (to + full) / 4 : to, false);
	};
	const onUp = () => {
		window.clearTimeout(press.current);
		const now = drag.current;
		drag.current = null;
		if (!now?.on) return;
		if (offset.current > (now.from < 0 ? -full * 0.75 : -full * 0.35)) return shut();
		slide(-full, true);
		close = shut;
	};
	const onContextMenu = (e: MouseEvent) => {
		e.preventDefault();
		// The menu key has no place of its own.
		const box = e.currentTarget.getBoundingClientRect();
		openMenu(e.clientX || box.left + 24, e.clientY || box.top + box.height / 2);
	};

	return (
		<div ref={row} className="swipe">
			<div className="swipe-actions">
				{props.actions.map((action) => (
					<button
						key={action.label}
						type="button"
						tabIndex={-1}
						className={action.danger ? "danger" : undefined}
						onClick={(e) => {
							const { rect } = from(e.currentTarget);
							shut();
							action.run({ rect });
						}}
					>
						{action.icon ? <Icon name={action.icon} size={20} /> : null}
						{action.short}
					</button>
				))}
			</div>
			<button
				type="button"
				className="row"
				onPointerDown={onDown}
				onPointerMove={onMove}
				onPointerUp={onUp}
				onPointerCancel={onUp}
				onContextMenu={onContextMenu}
				onClick={() => {
					if (moved.current) return;
					if (offset.current < 0) return shut();
					props.onClick();
				}}
			>
				{props.children}
			</button>
		</div>
	);
}
