import { createRoot } from "react-dom/client";
import { App } from "./App";
import { goBack } from "./app/router";
import { loadLibrary } from "./data/library";
import { settings } from "./data/settings";
import { platform } from "./platform";
import "./styles/base.css";

const page = document.documentElement;
page.dataset.platform = platform.name;
page.dataset.theme = settings.get().theme;
page.dataset.glass = settings.get().glass ? "on" : "off";

// Ask the browser not to clear the notes when the phone runs out of space.
void navigator.storage?.persist?.();
void loadLibrary();
platform.onBackButton?.(goBack);

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
