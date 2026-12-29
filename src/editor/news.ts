import { settings } from "../data/settings";
import { serverOf } from "./pairing";

/**
 * An AI tool has asked for something, or changed something: the server says so
 * at once to a device that waits for it. Without any AI tool nobody waits.
 */

/** The server answers after 50 seconds, whatever there is. */
const PATIENCE_MS = 70_000;
/** Without a connection, or when the server does not want so many. */
const LATER_MS = 30_000;
/** There is no AI tool; one that another device makes is seen then: what it writes must not take minutes to show. */
const NONE_MS = 60_000;
/** Several things come one after the other: what they are about, and the request. */
const TOGETHER_MS = 300;

/** Called while nobody rests, it is kept: the next rest is over at once. */
let woken = false;
let wake = () => {
	woken = true;
};
/** An AI tool was added on this device, or the user asked for what is new. */
export const lookForNews = () => wake();

const visible = () => document.visibilityState === "visible";

export async function followNews(signal: AbortSignal, onNews: () => void) {
	const { syncServer, syncKey } = settings.get();
	const { headers } = serverOf(syncServer, syncKey);
	let asking = new AbortController();
	const stop = () => {
		asking.abort();
		wake();
	};
	// Back again, or on another network: what was asked before may never be
	// answered, and a phone may stop the page before it hears that it is hidden.
	const seen = () => {
		asking.abort();
		if (visible()) wake();
	};
	const rest = (ms: number) =>
		new Promise<void>((resolve) => {
			const end = () => {
				window.clearTimeout(timer);
				woken = false;
				wake = () => {
					woken = true;
				};
				resolve();
			};
			const timer = window.setTimeout(end, ms);
			wake = end;
			if (woken) end();
		});
	signal.addEventListener("abort", stop);
	document.addEventListener("visibilitychange", seen);
	window.addEventListener("online", seen);
	let last: number | null = null;
	while (!signal.aborted) {
		if (!visible()) {
			await rest(NONE_MS);
			continue;
		}
		asking = new AbortController();
		const timer = window.setTimeout(() => asking.abort(), PATIENCE_MS);
		const answer = await fetch(`${syncServer}/api/agents/news${last === null ? "" : `?seen=${last}`}`, {
			headers,
			signal: asking.signal,
		})
			.then((response) => (response.ok ? response.json() : response.status))
			.catch(() => 0)
			.finally(() => window.clearTimeout(timer));
		if (signal.aborted) break;
		// This server does not offer it.
		if (answer === 404) break;
		if (typeof answer === "number") {
			if (visible()) await rest(LATER_MS);
			continue;
		}
		const { seen: number, agents } = answer as { seen: number; agents: number };
		if (last !== null && number !== last) {
			await rest(TOGETHER_MS);
			if (!signal.aborted) onNews();
		}
		last = number;
		if (!agents) await rest(NONE_MS);
	}
	signal.removeEventListener("abort", stop);
	document.removeEventListener("visibilitychange", seen);
	window.removeEventListener("online", seen);
}
