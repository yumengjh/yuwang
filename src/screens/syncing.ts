import { toast } from "@yumg/float-glass/react";
import { useEffect, useRef, useState } from "react";
import { shortDate } from "../data/dates";
import { useSettings } from "../data/settings";
import { type SyncStatus, syncNow, useSyncStatus } from "../editor/sync";

const LASTS_MS = 600;

/** Every look at the server says "syncing" for a moment: only one that lasts is shown. */
function useCalmStatus(): SyncStatus {
	const now = useSyncStatus();
	const syncing = now.state === "syncing";
	const [lasting, setLasting] = useState(syncing);
	const last = useRef(now);
	if (!syncing) last.current = now;
	useEffect(() => {
		if (!syncing) return setLasting(false);
		const timer = window.setTimeout(() => setLasting(true), LASTS_MS);
		return () => window.clearTimeout(timer);
	}, [syncing]);
	return syncing && lasting ? now : last.current;
}

const SYNCING = "正在同步…";

/** How it stands, in a few words; and how to ask for it, with something to see even when there was nothing to do. */
export function useSyncing() {
	const { syncServer, syncMode } = useSettings();
	const status = useCalmStatus();
	const [asked, setAsked] = useState(false);
	const { state, message, at } = status;
	const words = () => {
		if (!syncServer) return "关闭";
		if (syncMode === "off") return "已暂停";
		if (asked) return SYNCING;
		if (state === "elsewhere") return "另一个标签页在同步";
		if (message) return message;
		if (state === "synced" && at) return `已同步 ${shortDate(at)}`;
		if (state === "waiting") return at ? `上次同步 ${shortDate(at)}` : "还没有同步过";
		return SYNCING;
	};
	const ask = async () => {
		if (asked) return status;
		setAsked(true);
		const [now] = await Promise.all([syncNow(), new Promise((resolve) => window.setTimeout(resolve, LASTS_MS))]);
		setAsked(false);
		return now;
	};
	return {
		words: words(),
		/** Somebody has to do something about it. */
		wrong: state === "error" && syncMode !== "off" && !asked,
		possible: Boolean(syncServer) && syncMode !== "off" && state !== "elsewhere",
		ask,
		/** The same from a page that does not show how it stands. `came`: what there is to say about that page. */
		async askAndTell(came?: () => string) {
			const mine = toast(SYNCING);
			const { message } = await ask();
			// Something came that is told on its own, with a way to it.
			if (!message && came && !mine.open) return;
			toast(message ?? came?.() ?? "已同步");
		},
		/** Nobody but the user does it: then lists offer it too. */
		byHand: Boolean(syncServer) && syncMode === "manual",
	};
}
