import { createRoot } from "react-dom/client";
import { App } from "./App";
import { goBack } from "./app/router";
import { loadLibrary } from "./data/library";
import { settings } from "./data/settings";
import { platform } from "./platform";
import "./styles/base.css";
import "./styles/ios.css";
import "./styles/android.css";

const page = document.documentElement;
page.dataset.platform = platform.name;
page.dataset.theme = settings.get().theme;

// Ask the browser not to clear the notes when the phone runs out of space.
void navigator.storage?.persist?.();
void loadLibrary();
void platform.loadToolbarSkin?.();
platform.onBackButton?.(goBack);

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
