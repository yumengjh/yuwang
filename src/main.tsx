import { createRoot } from "react-dom/client";
import { App } from "./App";
import { goBack } from "./app/router";
import { GUEST, PAIR } from "./data/guest";
import { loadLibrary } from "./data/library";
import { repository } from "./data/repository";
import { emojiFont, settings } from "./data/settings";
import { startSync } from "./editor/sync";
import { platform } from "./platform";
import "@yumg/yueditor-emoji/style.css";
// Over the editor's own styles, and the app's over both.
import "@yumg/float-glass/style.css";
import "./styles/base.css";
import "./editor/editor.css";

const page = document.documentElement;
page.dataset.platform = platform.name;
page.dataset.theme = settings.get().theme;
page.dataset.glass = settings.get().glass ? "on" : "off";
page.dataset.spacing = settings.get().spacing ? "on" : "off";
page.dataset.emoji = emojiFont(settings.get().emoji) ? "android" : "system";

platform.followKeyboard?.();
platform.fitSafeArea?.();
const root = createRoot(document.getElementById("root") as HTMLElement);

if (platform.visits)
	window.addEventListener("hashchange", () => {
		if ((location.hash === PAIR) !== GUEST) location.reload();
	});

if (GUEST) {
	// Nothing of the app itself: not its notes, nor what it keeps in the browser.
	void import("./screens/Guest").then(({ GuestPage }) => root.render(<GuestPage />));
} else {
	// Ask the browser not to clear the notes when the phone runs out of space.
	void navigator.storage?.persist?.();
	void loadLibrary().then(startSync);
	platform.onBackButton?.(goBack);
	platform.onQuit?.(repository.settled);
	root.render(<App />);
}
