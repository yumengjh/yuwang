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
export function Islands({ canGoBack, children }: { canGoBack?: boolean; children?: ReactNode }) {
	return (
		<div className="ui-layer">
			<div className="edge" />
			{canGoBack ? (
				<div className="ui-glass ui-top-left">
					<IconButton icon="back" label="返回" onClick={() => back()} />
				</div>
			) : null}
			{children ? <div className="ui-glass ui-top-right">{children}</div> : null}
		</div>
	);
}

/** The one filled button of a page. */
export function WriteButton({ onClick }: { onClick(): void }) {
	return (
		<div className="ui-layer">
			<button type="button" className="ui-done write" aria-label="写笔记" title="写笔记" onClick={onClick}>
				<Icon name="write" size={26} />
			</button>
		</div>
	);
}

/** A page that scrolls behind its islands. */
export function Screen(props: {
	title: string;
	/** A line under the title. */
	note?: string;
	canGoBack?: boolean;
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
			<Islands canGoBack={props.canGoBack}>{props.actions}</Islands>
		</div>
	);
}
