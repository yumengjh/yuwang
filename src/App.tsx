import { useEffect, useLayoutEffect, useState } from "react";
import { Columns } from "./app/Columns";
import { useBending, useClear, useClearness, useLight } from "./app/glass";
import { takeFirstLoading } from "./app/loading";
import { begin, type Route, stackOf, start } from "./app/router";
import { useAppShortcuts } from "./app/shortcuts";
import { Ui } from "./app/Ui";
import { getLibrary, loadLibrary, useLibrary } from "./data/library";
import { emojiFont, settings, useSettings } from "./data/settings";
import { loadRequests } from "./editor/requests";
import { startSync } from "./editor/sync";
import { platform } from "./platform";
import { ChooseNote } from "./screens/ChooseNote";
import { ExportData, ImportData } from "./screens/Data";
import { Deleted } from "./screens/Deleted";
import { Home, newNote, startRoute } from "./screens/Home";
import { NoteScreen } from "./screens/Note";
import { Notes } from "./screens/Notes";
import { ManagePictures, Pictures } from "./screens/Pictures";
import { Requests } from "./screens/Requests";
import { Reminders } from "./screens/Reminders";
import { startReminding } from "./screens/reminding";
import { SettingsScreen } from "./screens/SettingsScreen";
import { Stickers } from "./screens/Stickers";
import { Sync } from "./screens/Sync";
import { AgentPage, Agents } from "./screens/Agents";
import { TimetablePage } from "./screens/Timetable";
import { addTodo, Todos } from "./screens/Todos";

function render(route: Route) {
	switch (route.screen) {
		case "home":
			return <Home />;
		case "notes":
			return <Notes notebookId={route.notebookId} />;
		case "todos":
			return <Todos />;
		case "reminders":
			return <Reminders />;
		case "deleted":
			return <Deleted />;
		case "requests":
			return <Requests />;
		case "note":
			return <NoteScreen {...route} />;
		case "timetable":
			return <TimetablePage {...route} />;
		case "settings":
			return <SettingsScreen />;
		case "stickers":
			return <Stickers />;
		case "pictures":
			return <Pictures />;
		case "managePictures":
			return <ManagePictures />;
		case "chooseNote":
			return <ChooseNote {...route} />;
		case "sync":
			return <Sync />;
		case "exportData":
			return <ExportData />;
		case "importData":
			return <ImportData />;
		case "agents":
			return <Agents />;
		case "agent":
			return <AgentPage {...route} />;
	}
}

function AppShortcuts() {
	useAppShortcuts();
	return null;
}

export function App() {
	const { status } = useLibrary();
	const { theme, glass, emoji, spacing } = useSettings();
	const liquid = useClear();
	useBending();
	useClearness();
	useLight();
	useEffect(() => {
		document.documentElement.dataset.theme = theme;
		platform.setTheme(theme);
	}, [theme]);

	useEffect(() => {
		document.documentElement.dataset.glass = glass ? "on" : "off";
	}, [glass]);

	useEffect(() => {
		document.documentElement.dataset.liquid = liquid ? "on" : "off";
	}, [liquid]);

	useEffect(() => {
		document.documentElement.dataset.spacing = spacing ? "on" : "off";
	}, [spacing]);

	useEffect(() => {
		document.documentElement.dataset.emoji = emojiFont(emoji) ? "android" : "system";
	}, [emoji]);

	// Not before: a new note needs a notebook.
	const ready = status === "ready";
	// The page to open with is there before anything is drawn, so that it does not slide in.
	const [begun, setBegun] = useState(false);
	useLayoutEffect(() => {
		if (!ready) return;
		begin(startRoute(getLibrary().notes, settings.get()));
		setBegun(true);
	}, [ready]);
	useEffect(() => {
		if (!ready) return;
		platform.onWidget?.((what) => {
			if (what === "todo") addTodo();
			else start(newNote(getLibrary().notebooks, settings.get().defaultNotebook));
		});
		startReminding();
		// The first page says how many there are.
		void loadRequests().catch(console.error);
	}, [ready]);

	const isDrawn = begun || status === "failed";
	useEffect(() => {
		// A note sees to it itself: there it goes on until the text is there.
		const top = stackOf().at(-1);
		if (isDrawn && !(begun && top?.screen === "note")) takeFirstLoading()?.ready(document.getElementById("root") as HTMLElement);
	}, [isDrawn, begun]);

	if (status === "loading" || (ready && !begun)) return null;
	if (status === "failed")
		return (
			<div className="empty whole">
				<p>笔记没有读出来，内容还在，请再试一次</p>
				<button type="button" className="ui-done" onClick={() => void loadLibrary().then(startSync)}>
					重试
				</button>
			</div>
		);
	return (
		<Ui>
			<AppShortcuts />
			<Columns render={render} />
		</Ui>
	);
}
