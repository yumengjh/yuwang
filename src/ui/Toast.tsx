import { useEffect } from "react";
import { createStore } from "../data/store";

interface Message {
	id: number;
	text: string;
	action?: { label: string; run(): void };
}
const message = createStore<Message | null>(null);
let ids = 0;

export function toast(text: string, action?: Message["action"]) {
	message.set({ id: ids++, text, action });
}

export function ToastHost() {
	const now = message.use();
	useEffect(() => {
		if (!now) return;
		const timer = window.setTimeout(() => message.set(null), now.action ? 6000 : 3500);
		return () => window.clearTimeout(timer);
	}, [now]);
	return (
		<div className="toast-place" role="status">
			{now ? (
				<div key={now.id} className="toast">
					<span>{now.text}</span>
					{now.action ? (
						<button
							type="button"
							onClick={() => {
								now.action?.run();
								message.set(null);
							}}
						>
							{now.action.label}
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}
