import { beginLoading } from "@yumg/yueloading";
import { LOADING } from "./loading";

/*
 * Runs in the page itself, before any other code of the app is there:
 * vite.config.ts makes one short script of it and puts it into index.html.
 */
if (location.hash !== "#pair") {
	// The color behind it: the theme that was chosen, not that of the system.
	try {
		const { theme } = JSON.parse(localStorage.getItem("yuwanglu:settings") ?? "{}");
		if (theme) document.documentElement.dataset.theme = theme;
	} catch {
		// Then it is that of the system.
	}
	window.yuwangLoading = beginLoading("#root", LOADING);
}
