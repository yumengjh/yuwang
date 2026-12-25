import { fitSafeArea } from "@yumg/float-glass";
import { toast } from "@yumg/float-glass/react";
import { copy } from "./copy";
import type { Platform } from "./types";

/** In a browser, on a phone or a computer. */
export const web: Platform = {
	name: "web",
	visits: true,
	kept: (what) => `${what}只保存在这个浏览器里，换一个浏览器或电脑看不到，清除网站数据会一起删除。`,
	edgeSwipeBack: false,
	/** The browser's own bars take the page's color. */
	setTheme(theme) {
		for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
			const scheme = theme === "auto" ? meta.dataset.scheme : theme;
			meta.content = scheme === "dark" ? "#1c1c1e" : "#fbfbfd";
		}
	},
	fitSafeArea,
	followKeyboard() {
		const view = window.visualViewport;
		if (!view) return;
		const measure = () => {
			// Enlarged with two fingers, less is seen as well.
			const covered = view.scale > 1.01 ? 0 : Math.round(innerHeight - view.offsetTop - view.height);
			document.documentElement.style.setProperty("--keyboard", `${Math.max(0, covered)}px`);
		};
		view.addEventListener("resize", measure);
		view.addEventListener("scroll", measure);
	},
	/** Many browsers on computers have nothing to share with: there it is copied. */
	async shareText(text) {
		if (!navigator.share) {
			await copy(text);
			toast("已复制");
			return;
		}
		await navigator.share({ text }).catch((error: Error) => {
			// Closed without a choice: that is an answer.
			if (error.name !== "AbortError") throw error;
		});
	},
	async shareFile(file) {
		const link = document.createElement("a");
		link.href = URL.createObjectURL(file);
		link.download = file.name;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
	},
};
