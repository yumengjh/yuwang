import type { Begun, LoadingOptions } from "@yumg/yueloading";

declare global {
	interface Window {
		yuwangLoading?: Begun;
	}
}

export const LOADING: LoadingOptions = { label: "正在打开…" };

/** What began in the page before the app was there; only once, for whoever sees to its end. */
export function takeFirstLoading() {
	const begun = window.yuwangLoading;
	window.yuwangLoading = undefined;
	return begun;
}
