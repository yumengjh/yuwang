import { useEffect, useState } from "react";
import { createStore } from "../data/store";

interface Message {
	text: string;
	action?: { label: string; run(): void };
}
const message = createStore<Message | null>(null);

export function toast(text: string, action?: Message["action"]) {
	message.set({ text, action });
}

export function ToastHost() {
	const now = message.use();
	const [shown, setShown] = useState(now);
	if (now && now !== shown) setShown(now);
	useEffect(() => {
		if (!now) return;
		// What can be taken back stays long enough to do so.
		const timer = window.setTimeout(() => message.set(null), now.action ? 6000 : 3500);
		return () => window.clearTimeout(timer);
	}, [now]);
	return (
		<div className="toast-place" role="status">
			<div className="ui-toast" data-open={now !== null} inert={!now}>
				{shown?.text}
				{shown?.action ? (
					<button
						type="button"
						onClick={() => {
							shown.action?.run();
							message.set(null);
						}}
					>
						{shown.action.label}
					</button>
				) : null}
			</div>
		</div>
	);
}
