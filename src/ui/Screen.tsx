import { type ReactNode, useRef } from "react";
import { back } from "../app/router";
import { Icon, type IconName } from "./Icon";

export function IconButton(props: { icon: IconName; label: string; strong?: boolean; disabled?: boolean; onClick(): void }) {
	return (
		<button
			type="button"
			className={`icon-button${props.strong ? " strong" : ""}`}
			aria-label={props.label}
			disabled={props.disabled}
			onClick={props.onClick}
		>
			<Icon name={props.icon} />
		</button>
	);
}

export function BackButton({ label }: { label: string }) {
	return (
		<button type="button" className="back-button" aria-label={`返回${label}`} onClick={() => back()}>
			<Icon name="back" />
			<span>{label}</span>
		</button>
	);
}

/** A page with a large title that shrinks into the bar as the page scrolls. */
export function Screen(props: {
	title: string;
	back?: string;
	actions?: ReactNode;
	/** The bar at the bottom. */
	footer?: ReactNode;
	children: ReactNode;
}) {
	const root = useRef<HTMLDivElement>(null);
	return (
		<div ref={root} className="screen">
			<header className="bar">
				<div className="bar-side">{props.back ? <BackButton label={props.back} /> : null}</div>
				<span className="bar-title" aria-hidden="true">
					{props.title}
				</span>
				<div className="bar-side end">{props.actions}</div>
			</header>
			<main
				className="scroll"
				onScroll={(e) => root.current?.toggleAttribute("data-scrolled", e.currentTarget.scrollTop > 34)}
			>
				<h1>{props.title}</h1>
				{props.children}
			</main>
			{props.footer ? <footer className="bar bottom">{props.footer}</footer> : null}
		</div>
	);
}
