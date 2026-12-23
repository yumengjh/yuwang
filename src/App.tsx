import { useEffect } from "react";
import type { Route } from "./app/router";
import { Stack } from "./app/Stack";
import { loadLibrary, useLibrary } from "./data/library";
import { useSettings } from "./data/settings";
import { platform } from "./platform";
import { Deleted } from "./screens/Deleted";
import { Home } from "./screens/Home";
import { NoteScreen } from "./screens/Note";
import { Notes } from "./screens/Notes";
import { SettingsScreen } from "./screens/SettingsScreen";
import { OverlayHost } from "./ui/Overlay";
import { ToastHost } from "./ui/Toast";

function render(route: Route) {
	switch (route.screen) {
		case "home":
			return <Home />;
		case "notes":
			return <Notes notebookId={route.notebookId} />;
		case "deleted":
			return <Deleted />;
		case "note":
			return <NoteScreen {...route} />;
		case "settings":
			return <SettingsScreen />;
	}
}

export function App() {
	const { status } = useLibrary();
	const { theme, glass } = useSettings();
	useEffect(() => {
		document.documentElement.dataset.theme = theme;
		platform.setTheme(theme);
	}, [theme]);

	useEffect(() => {
		document.documentElement.dataset.glass = glass ? "on" : "off";
	}, [glass]);

	if (status === "loading") return null;
	if (status === "failed")
		return (
			<div className="empty whole">
				<p>笔记没有读出来，内容还在，请再试一次</p>
				<button type="button" className="ui-done" onClick={() => void loadLibrary()}>
					重试
				</button>
			</div>
		);
	return (
		<>
			<Stack render={render} />
			<OverlayHost />
			<ToastHost />
		</>
	);
}
