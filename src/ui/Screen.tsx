import type { ReactNode } from "react";
import { back } from "../app/router";
import { Icon, type IconName } from "./Icon";

export function IconButton(props: {
	icon: IconName;
	label: string;
	disabled?: boolean;
	/** Gets the button, for what opens from it. */
	onClick(button: HTMLButtonElement): void;
}) {
	return (
		<button
			type="button"
			className="ui-btn"
			aria-label={props.label}
			title={props.label}
			disabled={props.disabled}
			// Text being written keeps its caret and keyboard.
			onMouseDown={(e) => e.preventDefault()}
			onClick={(e) => props.onClick(e.currentTarget)}
		>
			<Icon name={props.icon} />
		</button>
	);
}

/** What floats over a page: back at the left, and one island at the right. */
export function Islands({ canGoBack, left, children }: { canGoBack?: boolean; left?: ReactNode; children?: ReactNode }) {
	return (
		<div className="ui-layer">
			<div className="edge" />
			{left || canGoBack ? (
				<div className="ui-glass ui-top-left">
					{left ?? <IconButton icon="back" label="返回" onClick={() => back()} />}
				</div>
			) : null}
			{children ? <div className="ui-glass ui-top-right">{children}</div> : null}
		</div>
	);
}

/** A button with words, for an island or a bar. */
export function TextButton(props: {
	label: string;
	icon?: IconName;
	danger?: boolean;
	disabled?: boolean;
	onClick(button: HTMLButtonElement): void;
}) {
	return (
		<button
			type="button"
			className={`ui-btn ui-text${props.danger ? " ui-danger" : ""}`}
			disabled={props.disabled}
			onClick={(e) => props.onClick(e.currentTarget)}
		>
			{props.icon ? <Icon name={props.icon} size={22} /> : null}
			{props.label}
		</button>
	);
}

/** The islands at the bottom of a page: they stay above the keyboard. */
export function BottomBar({ children }: { children: ReactNode }) {
	return (
		<div className="ui-layer bottom">
			<div className="bottom-bar">{children}</div>
		</div>
	);
}

/** A page that scrolls behind its islands. */
export function Screen(props: {
	title: string;
	/** A line under the title. */
	note?: string;
	canGoBack?: boolean;
	/** In place of the way back. */
	left?: ReactNode;
	actions?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="screen">
			<main className="scroll">
				<h1>{props.title}</h1>
				{props.note ? <p className="title-note">{props.note}</p> : null}
				{props.children}
			</main>
			<Islands canGoBack={props.canGoBack} left={props.left}>
				{props.actions}
			</Islands>
		</div>
	);
}
