import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { closeOverlay, usePlace } from "../app/router";
import { Icon, type IconName } from "./Icon";

/** Draws the open sheet or dialog, and keeps it for its way out. */
export function OverlayHost() {
	const { overlay } = usePlace();
	const [shown, setShown] = useState<ReactNode>(null);
	if (overlay && overlay !== shown) setShown(overlay);
	useEffect(() => {
		if (overlay || !shown) return;
		const timer = window.setTimeout(() => setShown(null), 260);
		return () => window.clearTimeout(timer);
	}, [overlay, shown]);
	if (!shown) return null;
	return (
		<div className="overlay" data-leaving={overlay ? undefined : ""}>
			<button type="button" className="backdrop" aria-label="关闭" onClick={() => closeOverlay()} />
			{shown}
		</div>
	);
}

export interface Choice {
	label: string;
	icon?: IconName;
	/** A dot of this notebook color in place of the icon. */
	color?: string;
	on?: boolean;
	danger?: boolean;
	/** Opens another sheet in place of this one. */
	stays?: boolean;
	run(): void;
}

export function Sheet({ title, note, choices }: { title: string; note?: string; choices: Choice[] }) {
	return (
		<div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
			<div className="sheet-head">
				<strong>{title}</strong>
				{note ? <small>{note}</small> : null}
			</div>
			<div className="card">
				{choices.map((choice) => (
					<button
						key={choice.label}
						type="button"
						className={`row${choice.danger ? " danger" : ""}`}
						onClick={() => (choice.stays ? choice.run() : closeOverlay(choice.run))}
					>
						{choice.color ? <i className="dot" data-color={choice.color} /> : null}
						{choice.icon ? <Icon name={choice.icon} size={22} /> : null}
						<span className="row-label">{choice.label}</span>
						{choice.on ? (
							<span className="row-check">
								<Icon name="done" size={20} />
							</span>
						) : null}
					</button>
				))}
			</div>
			<button type="button" className="sheet-cancel" onClick={() => closeOverlay()}>
				取消
			</button>
		</div>
	);
}

export function Dialog(props: {
	title: string;
	text?: string;
	action: string;
	danger?: boolean;
	disabled?: boolean;
	onAction(): void;
	children?: ReactNode;
}) {
	const root = useRef<HTMLFormElement>(null);
	useEffect(() => root.current?.querySelector<HTMLElement>("[data-focus]")?.focus(), []);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (!props.disabled) closeOverlay(props.onAction);
	};
	return (
		<form ref={root} className="dialog" role="alertdialog" aria-modal="true" aria-label={props.title} onSubmit={submit}>
			<strong>{props.title}</strong>
			{props.text ? <p>{props.text}</p> : null}
			{props.children}
			<div className="dialog-actions">
				<button type="button" onClick={() => closeOverlay()}>
					取消
				</button>
				<button type="submit" className={props.danger ? "danger" : "strong"} disabled={props.disabled}>
					{props.action}
				</button>
			</div>
		</form>
	);
}
