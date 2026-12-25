import { registerPlugin } from "@capacitor/core";
import type { Answer, Notice, Notifier } from "./types";

/**
 * The system's own notifications: ios/App/App/RemindersPlugin.swift and
 * android/…/Reminders.java. They know nothing of notes: they send what they are
 * given, and keep what was answered until the page has seen to it.
 */
const Reminders = registerPlugin<{
	set(options: { items: object[]; known: string[] }): Promise<void>;
	permission(): Promise<{ state: "granted" | "denied" | "ask" }>;
	ask(): Promise<{ state: "granted" | "denied" | "ask" }>;
	openSettings(): Promise<void>;
	answers(): Promise<{ answers: Answer[] }>;
	handled(options: { count: number }): Promise<void>;
	addListener(event: "answer", listener: () => void): Promise<unknown>;
}>("Reminders");

/** `most`: how many the system takes at a time. */
export const notifier = (most: number): Notifier => ({
	most,
	set: (notices: Notice[], known) =>
		Reminders.set({ items: notices.map(({ when, ...rest }) => ({ ...rest, ...when })), known }),
	permission: async () => (await Reminders.permission()).state,
	ask: async () => (await Reminders.ask()).state,
	openSettings: () => void Reminders.openSettings().catch(console.error),
	onAnswer(listener) {
		let turn = Promise.resolve();
		const look = () => {
			turn = turn
				.then(async () => {
					const { answers } = await Reminders.answers();
					if (!answers.length) return;
					for (const answer of answers) await listener(answer).catch(console.error);
					// Only now: should the app end before, they are there the next time.
					await Reminders.handled({ count: answers.length });
				})
				.catch(console.error);
		};
		void Reminders.addListener("answer", look);
		// One that came while the page was asleep.
		document.addEventListener("visibilitychange", () => {
			if (!document.hidden) look();
		});
		look();
	},
});
