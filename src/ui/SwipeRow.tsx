import { type PointerEvent, type ReactNode, useRef } from "react";
import { Icon, type IconName } from "./Icon";

const WIDTH = 76;
let close: (() => void) | null = null;

/** A row that shows its actions when it is pushed to the left. */
export function SwipeRow(props: {
	actions: { icon: IconName; label: string; danger?: boolean; run(): void }[];
	onClick(): void;
	children: ReactNode;
}) {
	const row = useRef<HTMLDivElement>(null);
	const drag = useRef<{ x: number; y: number; from: number; on: boolean } | null>(null);
	const offset = useRef(0);
	const moved = useRef(false);
	const full = props.actions.length * WIDTH;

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

	const onDown = (e: PointerEvent) => {
		moved.current = false;
		if (offset.current === 0 && close) {
			// The first touch elsewhere only closes the open row.
			close();
			close = null;
			moved.current = true;
			return;
		}
		if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, from: offset.current, on: false };
	};
	const onMove = (e: PointerEvent<HTMLButtonElement>) => {
		const now = drag.current;
		if (!now) return;
		const dx = e.clientX - now.x;
		if (!now.on) {
			if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - now.y)) return;
			now.on = true;
			moved.current = true;
			e.currentTarget.setPointerCapture(e.pointerId);
		}
		const to = Math.min(0, now.from + dx);
		slide(to < -full ? -full + (to + full) / 4 : to, false);
	};
	const onUp = () => {
		const now = drag.current;
		drag.current = null;
		if (!now?.on) return;
		if (offset.current > (now.from < 0 ? -full * 0.75 : -full * 0.35)) return shut();
		slide(-full, true);
		close = shut;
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
						onClick={() => {
							shut();
							action.run();
						}}
					>
						<Icon name={action.icon} size={22} />
						{action.label}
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
