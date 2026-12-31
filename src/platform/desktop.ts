import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Platform } from "./types";
import { web } from "./web";

/** Windows shows the pages with Edge, whose filters bend them without a picture: src/app/glass.ts. */
const MAC = navigator.userAgent.includes("Macintosh");

/** A window of its own on a Mac or Windows computer: desktop/src/main.rs is the other side. */
export const desktop: Platform = {
	name: "desktop",
	kept: (what) => `${what}只保存在这台电脑上，和浏览器里、手机上的不是同一份。`,
	edgeSwipeBack: false,
	setTheme: (theme) => void invoke("set_theme", { theme }).catch(console.error),
	/** The window asks where to keep whatever is downloaded, also by the editor. */
	shareFile: web.shareFile,
	shareText: web.shareText,
	picture: MAC
		? async () => new Blob([await invoke<ArrayBuffer>("picture")], { type: "image/jpeg" })
		: undefined,
	onQuit(saved) {
		void listen("quit", async () => {
			// What the editor, its versions and a board wait for to hand over their last changes.
			Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
			Object.defineProperty(document, "hidden", { configurable: true, value: true });
			document.dispatchEvent(new Event("visibilitychange"));
			await saved().catch(console.error);
			await invoke("quit");
		});
	},
};
