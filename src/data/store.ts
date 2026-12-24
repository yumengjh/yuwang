import { useSyncExternalStore } from "react";

/** A value that React components can follow. */
export function createStore<T>(initial: T) {
	let value = initial;
	const listeners = new Set<() => void>();
	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		return () => void listeners.delete(listener);
	};
	let later = 0;
	const tell = () => {
		window.clearTimeout(later);
		later = 0;
		for (const listener of [...listeners]) listener();
	};
	return {
		get: () => value,
		set(next: T) {
			value = next;
			tell();
		},
		/** Told within a moment, once for all that come one after another. */
		setQuietly(next: T) {
			value = next;
			later ||= window.setTimeout(tell, 200);
		},
		subscribe,
		use: () => useSyncExternalStore(subscribe, () => value),
	};
}
