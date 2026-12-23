import { App } from "@capacitor/app";
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from "@capacitor/core";
import type { Platform } from "./types";

const name = Capacitor.getPlatform() as Platform["name"];

const ios: Platform = {
	name: "ios",
	edgeSwipeBack: true,
	loadToolbarSkin: () =>
		Promise.all([import("../editor/liquid-glass/liquid-glass.css"), import("../editor/liquid-glass/liquid-glass.js")]),
	setTheme(theme) {
		const style = { auto: SystemBarsStyle.Default, light: SystemBarsStyle.Light, dark: SystemBarsStyle.Dark }[theme];
		SystemBars.setStyle({ style }).catch(() => {});
	},
};

/** android/app/src/main/java/cn/yumg/yuwanglu/NightModePlugin.java */
const NightMode = registerPlugin<{ set(options: { theme: string }): Promise<void> }>("NightMode");

const android: Platform = {
	name: "android",
	edgeSwipeBack: false,
	async setTheme(theme) {
		await NightMode.set({ theme });
		await SystemBars.setStyle({ style: SystemBarsStyle.Default });
	},
	onBackButton(goBack) {
		void App.addListener("backButton", () => {
			if (!goBack()) void App.minimizeApp();
		});
	},
};

/** In a browser, for development. */
const web: Platform = { name: "web", edgeSwipeBack: false, setTheme() {} };

export const platform = { ios, android, web }[name];
