import { App } from "@capacitor/app";
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from "@capacitor/core";
import type { Platform } from "./types";

const name = Capacitor.getPlatform() as Platform["name"];

/**
 * ios/App/App/ShareFilePlugin.swift and android/…/ShareFilePlugin.java. Done
 * when the system's sheet is open.
 */
const ShareFile = registerPlugin<{
	share(options: { name: string; type: string; data: string }): Promise<void>;
	shareText(options: { text: string }): Promise<void>;
}>("ShareFile");

const base64 = (file: File) =>
	new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
const shareFile = async (file: File) => ShareFile.share({ name: file.name, type: file.type, data: await base64(file) });
const shareText = (text: string) => ShareFile.shareText({ text });

const ios: Platform = {
	name: "ios",
	edgeSwipeBack: true,
	shareFile,
	shareText,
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
	shareFile,
	shareText,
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
const web: Platform = {
	name: "web",
	edgeSwipeBack: false,
	setTheme() {},
	shareText: (text) => (navigator.share ? navigator.share({ text }) : navigator.clipboard.writeText(text)),
	async shareFile(file) {
		const link = document.createElement("a");
		link.href = URL.createObjectURL(file);
		link.download = file.name;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	},
};

export const platform = { ios, android, web }[name];
