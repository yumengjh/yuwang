import { toast } from "@yumg/float-glass/react";
import { useEffect, useState } from "react";
import { platform } from "../platform";
import type { Notice } from "../platform/types";

/**
 * Notifications at a time, for whatever has one. A source says what it wants
 * sent and is told what was answered; this keeps the system's list the same as
 * theirs. To remind of something new, add a source: nothing else changes.
 */
export interface Source {
	/** What its ids begin with; no spaces. */
	kind: string;
	/** All that still hold, also those whose time has passed: what is missing is taken back. */
	list(): Wanted[];
	/** `action`: "open", or the id of one of its buttons. */
	answer(ref: string[], action: string): Promise<void> | void;
}
export interface Wanted extends Pick<Notice, "title" | "body" | "buttons"> {
	/** What it is about, for `answer`; no spaces. */
	ref: string[];
	/** Once, by the clock wherever one is: "2026-12-30T09:30". */
	at?: string;
	/** Or again and again, every day or on some days of the week. */
	every?: { time: string; weekdays?: number[] };
}

const sources: Source[] = [];

/** When it comes next; null when that is over. */
export function nextTime(wanted: Pick<Wanted, "at" | "every">, now = new Date()): Date | null {
	const { at, every } = wanted;
	if (at) {
		const time = new Date(at);
		return time > now ? time : null;
	}
	if (!every) return null;
	const [hour, minute] = every.time.split(":").map(Number);
	// Today's may be over: the same weekday is a week ahead.
	for (let days = 0; days <= 7; days++) {
		const time = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute);
		if (time > now && (every.weekdays?.includes(time.getDay()) ?? true)) return time;
	}
	return null;
}

/** For the system each is one time of the day, on one weekday or on all. Another time is another id. */
function noticesOf(kind: string, wanted: Wanted): Notice[] {
	const { ref, at, every, ...rest } = wanted;
	const notice = (name: string, when: Notice["when"]): Notice => ({ ...rest, id: [kind, name, ...ref].join(" "), when });
	if (at) return [notice(at, { at })];
	if (!every) return [];
	const { time, weekdays } = every;
	if (!weekdays || weekdays.length === 7) return [notice(time, { time })];
	return weekdays.map((weekday) => notice(`${weekday}@${time}`, { time, weekday }));
}
const nextOf = ({ when }: Notice) =>
	nextTime(
		"at" in when
			? when
			: { every: { time: when.time, weekdays: when.weekday === undefined ? undefined : [when.weekday] } },
	);

let sent = "";
/** Said already, that notifications are needed. */
let told = false;
let turn = Promise.resolve();

async function update() {
	const { notifier } = platform;
	if (!notifier) return;
	const all = sources.flatMap((source) => source.list().flatMap((wanted) => noticesOf(source.kind, wanted)));
	const coming = all
		.map((notice) => ({ notice, next: nextOf(notice) }))
		.filter((each): each is { notice: Notice; next: Date } => each.next !== null)
		.sort((a, b) => +a.next - +b.next)
		.map(({ notice }) => notice);
	const known = all.map(({ id }) => id);
	const now = JSON.stringify([coming, known]);
	if (now === sent) return;
	const state = await notifier.permission();
	if (state !== "granted") {
		// They may have come in from another device: nobody has been asked here yet.
		if (coming.length && state === "ask" && !told) {
			told = true;
			toast("有提醒要发，还没有允许通知", { label: "允许", run: () => void askToNotify() });
		}
		return;
	}
	await notifier.set(coming.slice(0, notifier.most), known);
	sent = now;
}

let timer = 0;
/** Something changed that there may be a notification for. */
export function noticesChanged() {
	window.clearTimeout(timer);
	const run = () => {
		turn = turn.then(update).catch(console.error);
	};
	// About to sleep: there may be no later.
	if (document.hidden) run();
	else timer = window.setTimeout(run, 500);
}

/** Begin, once the sources can say what they want. */
export function startNotices(all: Source[]) {
	const { notifier } = platform;
	if (!notifier || sources.length) return;
	sources.push(...all);
	notifier.onAnswer(async ({ id, action }) => {
		const [kind, , ...ref] = id.split(" ");
		await sources.find((source) => source.kind === kind)?.answer(ref, action);
	});
	// Notifications may be allowed by now, and there is room for further ones.
	document.addEventListener("visibilitychange", noticesChanged);
	noticesChanged();
}

let refused = 0;
/** A time was just chosen: the moment to ask for leave, where that was not done yet. */
export async function askToNotify() {
	const { notifier } = platform;
	if (!notifier) {
		if (!told) toast("时间记下了，到时由手机上的鱼忘提醒");
		told = true;
		return;
	}
	told = true;
	let state = await notifier.permission();
	if (state === "ask") state = await notifier.ask();
	if (state === "granted") return noticesChanged();
	// Not with every tap on another hour.
	if (Date.now() - refused < 30_000) return;
	refused = Date.now();
	toast("系统没有允许通知，到时间不会提醒", { label: "去设置", run: notifier.openSettings });
}

/** Whether notifications come through; null until that is known. */
export function useAllowed() {
	const [allowed, setAllowed] = useState<"granted" | "denied" | "ask" | null>(null);
	useEffect(() => {
		const look = () => void platform.notifier?.permission().then(setAllowed, console.error);
		look();
		// The system's question, and its settings, leave the app for a moment.
		document.addEventListener("visibilitychange", look);
		window.addEventListener("focus", look);
		return () => {
			document.removeEventListener("visibilitychange", look);
			window.removeEventListener("focus", look);
		};
	}, []);
	const allow = () =>
		allowed === "denied"
			? platform.notifier?.openSettings()
			: void askToNotify().then(async () => setAllowed((await platform.notifier?.permission()) ?? null));
	return { allowed, allow };
}
