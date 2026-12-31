import { App } from "@capacitor/app";
import { Capacitor, registerPlugin, SystemBars, SystemBarsStyle } from "@capacitor/core";
import { isTauri } from "@tauri-apps/api/core";
import { desktop } from "./desktop";
import { notifier } from "./reminders";
import type { Platform } from "./types";
import { web } from "./web";

const name = isTauri() ? "desktop" : (Capacitor.getPlatform() as "ios" | "android" | "web");

/**
 * ios/App/App/ShareFilePlugin.swift and android/…/ShareFilePlugin.java. Done
 * when the system's sheet is open.
 */
const ShareFile = registerPlugin<{
	share(options: { name: string; type: string; data: string }): Promise<void>;
	shareText(options: { text: string }): Promise<void>;
}>("ShareFile");

const base64 = (file: Blob) =>
	new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
/**
 * A web view has no downloads: what the editor and its plugins offer to
 * download goes to the system's sheet.
 */
function shareDownloads() {
	const click = HTMLAnchorElement.prototype.click;
	HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
		const { href, download } = this;
		if (!download || !/^(blob|data):/.test(href)) return click.call(this);
		void fetch(href)
			.then((found) => found.blob())
			.then((blob) => shareFile(new File([blob], download, { type: blob.type })))
			.catch(console.error);
	};
}

const shareFile = async (file: File) => ShareFile.share({ name: file.name, type: file.type, data: await base64(file) });
const shareText = (text: string) => ShareFile.shareText({ text });

/** ios/App/App/CutoutPlugin.swift: what holding a finger on a photo does in Photos. */
const Cutout = registerPlugin<{ subject(options: { data: string }): Promise<{ data: string }> }>("Cutout");

/** ios/App/App/GlassPlugin.swift: a page cannot see itself. */
const Glass = registerPlugin<{ picture(): Promise<{ data: string }>; tick(): Promise<void> }>("Glass");

const kept = (what: string) => `${what}只保存在这台设备上，删除 app 会一起删除。`;

/** What a tap on a widget opens: ios/App/Widget/Widgets.swift. The scheme is in Info.plist. */
const WIDGETS = new Map([
	["yuwanglu://write", "note"],
	["yuwanglu://todo", "todo"],
] as const);

const ios: Platform = {
	name: "ios",
	kept,
	edgeSwipeBack: true,
	async cutout(image) {
		const answer = await Cutout.subject({ data: await base64(image) }).catch((error: Error) => {
			// The plugin's words for a picture with nothing in it: not a failure.
			if (error.message === "No subject") return null;
			throw error;
		});
		if (!answer) return null;
		const { data } = answer;
		return (await fetch(`data:image/png;base64,${data}`)).blob();
	},
	async picture() {
		const { data } = await Glass.picture();
		return (await fetch(`data:image/jpeg;base64,${data}`)).blob();
	},
	tick() {
		void Glass.tick();
	},
	shareFile,
	shareText,
	setTheme(theme) {
		const style = { auto: SystemBarsStyle.Default, light: SystemBarsStyle.Light, dark: SystemBarsStyle.Dark }[theme];
		SystemBars.setStyle({ style }).catch(() => {});
	},
	// It keeps 64; the others are for what is to come again in an hour.
	notifier: notifier(56),
	onWidget(open) {
		// The one that started the app is kept until somebody listens.
		void App.addListener("appUrlOpen", ({ url }) => {
			for (const [link, what] of WIDGETS) if (url === link) open(what);
		});
	},
};

/** android/app/src/main/java/cn/yumg/yuwanglu/NightModePlugin.java */
const NightMode = registerPlugin<{ set(options: { theme: string }): Promise<void> }>("NightMode");

const android: Platform = {
	name: "android",
	kept,
	androidEmoji: true,
	// What one app hands to another has to fit in a megabyte.
	mostCopied: 400_000,
	edgeSwipeBack: false,
	shareFile,
	shareText,
	async setTheme(theme) {
		await NightMode.set({ theme });
		await SystemBars.setStyle({ style: SystemBarsStyle.Default });
	},
	notifier: notifier(200),
	onBackButton(goBack) {
		void App.addListener("backButton", () => {
			if (!goBack()) void App.minimizeApp();
		});
	},
};

if (name === "ios" || name === "android") shareDownloads();

export const platform = { ios, android, web, desktop }[name];
